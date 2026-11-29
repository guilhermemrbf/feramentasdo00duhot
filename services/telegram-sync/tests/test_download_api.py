import os
import unittest
import uuid
from contextlib import contextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from cryptography.fernet import Fernet
from fastapi import HTTPException
from fastapi.testclient import TestClient
from telethon import types

import app
import downloads


class DownloadTests(unittest.IsolatedAsyncioTestCase):
    async def test_gateway_and_owner_required(self):
        with patch.object(downloads, 'enabled', True), patch.dict(os.environ, {
            'TELEGRAM_DOWNLOAD_GATEWAY_SECRET': 'fixture-only',
        }):
            browser = TestClient(app.app)
            self.assertEqual(browser.post('/download-command', json={'action': 'overview'}).status_code, 404)
            response = browser.post('/download-command', json={'action': 'overview'},
                                    headers={'X-Mousefy-Gateway': 'fixture-only'})
            self.assertEqual(response.status_code, 401)

    async def test_phone_code_uses_encrypted_state_and_no_plaintext_password(self):
        user = str(uuid.uuid4())
        login_id = uuid.uuid4()
        conn = MagicMock()
        conn.execute.return_value.fetchone.side_effect = [{'value': 3}, None, {'id': login_id}]
        cipher = Fernet(Fernet.generate_key())
        tg = AsyncMock()
        tg.session.save = MagicMock(return_value='session-fixture')
        tg.send_code_request.return_value = SimpleNamespace(phone_code_hash='hash-fixture')
        @contextmanager
        def db():
            yield conn
        @contextmanager
        def lock(_key):
            yield True
        with patch.object(downloads, 'dependencies', return_value=(lambda: cipher, lambda _: tg, db, None)):
            response = await downloads.login(user, downloads.Command(action='begin_login', phone='+5511999999999'),
                                             SimpleNamespace(lock=lock))
        self.assertEqual(response, {'login': 'code', 'loginId': login_id})
        stored = conn.execute.call_args.args[1][1]
        self.assertNotIn('session-fixture', stored)
        self.assertIn('session-fixture', cipher.decrypt(stored.encode()).decode())
        tg.disconnect.assert_awaited_once()

    async def test_source_selection_only_uses_accessible_and_unprotected_dialogs(self):
        def chat(chat_id, protected):
            return types.Chat(id=chat_id, title='Grupo', photo=types.ChatPhotoEmpty(),
                              participants_count=1, date=None, version=1, noforwards=protected)
        async def dialogs(**kwargs):
            for key, protected in [(2, False), (3, True)]:
                yield SimpleNamespace(id=-key, name='Grupo', entity=chat(key, protected), input_entity=f'peer-{key}')
        telegram = SimpleNamespace(iter_dialogs=dialogs)
        self.assertEqual(await downloads.resolve(telegram, '-2'), 'peer-2')
        with self.assertRaises(ValueError):
            await downloads.resolve(telegram, '-3')
        with self.assertRaises(ValueError):
            await downloads.resolve(telegram, '-4')
        result = await downloads.sources(telegram, 0)
        self.assertEqual([row['protected'] for row in result['sources']], [False, True])

    async def test_cross_owner_cannot_get_file_ticket(self):
        conn = MagicMock()
        conn.execute.return_value.fetchone.return_value = {'value': 3}
        @contextmanager
        def db():
            yield conn
        repo = MagicMock()
        repo.jobs.return_value = None
        user, job_id = str(uuid.uuid4()), uuid.uuid4()
        with patch.object(downloads, 'dependencies', return_value=(None, None, db, None)):
            with self.assertRaises(HTTPException) as failure:
                await downloads.execute(user, downloads.Command(action='ticket', jobId=job_id), repo)
        repo.jobs.assert_called_once_with(user, job_id)
        self.assertEqual(failure.exception.status_code, 404)

    async def test_create_persists_filtered_download_job(self):
        user, connection_id, job_id = str(uuid.uuid4()), uuid.uuid4(), uuid.uuid4()
        locked = MagicMock()
        locked.__enter__.return_value = True
        conn = MagicMock()
        cipher = Fernet(Fernet.generate_key())
        encrypted = cipher.encrypt(b'session-fixture').decode()
        conn.execute.return_value.fetchone.side_effect = [
            {'value': 3}, {'id': connection_id, 'session_ciphertext': encrypted}, {'id': job_id},
        ]
        @contextmanager
        def db():
            yield conn
        repo = MagicMock()
        repo.lock.return_value = locked
        repo.jobs.return_value = {'id': job_id, 'status': 'queued'}
        tg = AsyncMock()
        tg.is_user_authorized.return_value = True
        tg.get_entity.return_value = SimpleNamespace(title='Meu canal', noforwards=False)
        request = downloads.Command(action='create', connectionId=connection_id,
                                    sourceId='-100123', days=7, messageLimit=200, categories=['photo', 'voice'])
        with patch.object(downloads, 'dependencies', return_value=(lambda: cipher, lambda _: tg, db, None)), \
                patch.object(downloads, 'resolve', new=AsyncMock(return_value='peer-fixture')):
            response = await downloads.execute(user, request, repo)
        self.assertEqual(response['job']['status'], 'queued')
        values = conn.execute.call_args.args[1]
        self.assertEqual(values[:5], (user, connection_id, '-100123', 'Meu canal', ['photo', 'voice']))
        self.assertEqual(values[6], 200)
        self.assertIsNotNone(values[5])
