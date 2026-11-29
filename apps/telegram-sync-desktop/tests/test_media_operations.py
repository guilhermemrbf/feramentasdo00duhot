import asyncio
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from telethon import types

from local_app.domain import UserError
from local_app.media_operations import MediaOperations
from local_app.store import Store


def message(message_id, media_id=None, protected=False):
    now = datetime.now(timezone.utc)
    media = None
    if media_id is not None:
        media = types.MessageMediaDocument(document=types.Document(
            id=media_id, access_hash=5, file_reference=b'', date=now,
            mime_type='video/mp4', size=3, dc_id=1, attributes=[],
        ))
    return types.Message(
        id=message_id, peer_id=types.PeerChannel(10), date=now,
        message='Texto de teste', media=media, noforwards=protected,
    )


class MediaOperationsTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.directory = Path(directory.name)
        self.store = Store(self.directory / 'test.sqlite')
        self.addCleanup(self.store.close)
        self.tg = AsyncMock()
        self.tg.get_me.return_value = SimpleNamespace(id=42)
        engine = SimpleNamespace(
            lock=asyncio.Lock(), connected=AsyncMock(return_value=self.tg), store=self.store,
            emit=MagicMock(), stopping=False, verify_license=AsyncMock(),
        )
        self.operations = MediaOperations(engine)

    async def test_download_deduplicates_and_never_transfers_protected_media(self):
        async def rows(*_args, **_kwargs):
            yield message(4, 987)
            yield message(3, 987)
            yield message(2, 654, protected=True)

        async def transfer(_message, file, progress_callback):
            file.write(b'abc')
            progress_callback(3, 3)

        self.tg.download_media.side_effect = transfer
        with patch('local_app.media_operations.iter_messages', rows):
            self.assertEqual(await self.operations.download(-10010, None, self.directory, ['video'], 50),
                             (1, 0, 3, False))
            self.assertEqual(await self.operations.download(-10010, None, self.directory, ['video'], 50),
                             (0, 1, 3, False))
        self.tg.download_media.assert_awaited_once()
        self.assertEqual([item.read_bytes() for item in self.directory.rglob('*.mp4')], [b'abc'])

    async def test_pause_keeps_completed_files_and_removes_temporary_file(self):
        async def rows(*_args, **_kwargs):
            yield message(5, 421)
            yield message(4, 987)

        async def transfer(item, file, progress_callback):
            file.write(b'abc' if item.id == 5 else b'ab')
            if item.id == 4:
                self.operations.cancel.set()
            progress_callback(3 if item.id == 5 else 2, 3)

        self.tg.download_media.side_effect = transfer
        with patch('local_app.media_operations.iter_messages', rows):
            self.assertEqual(await self.operations.download(-10010, 23, self.directory, ['video'], 50),
                             (1, 0, 2, True))
        self.assertEqual([item.read_bytes() for item in self.directory.rglob('*.mp4')], [b'abc'])
        self.assertEqual(list(self.directory.rglob('*.part')), [])

    async def test_forward_requires_confirmation_and_rejects_protected_message(self):
        with self.assertRaises(UserError):
            await self.operations.forward(-10010, None, -10020, None, [1], confirmed=False)
        self.operations.engine.connected.assert_not_awaited()
        self.tg.get_messages.return_value = [message(1, protected=True)]
        with patch('local_app.media_operations.managed_entity', new=AsyncMock(return_value=SimpleNamespace(forum=False))):
            with self.assertRaisesRegex(UserError, 'protegida'):
                await self.operations.forward(-10010, None, -10020, None, [1], confirmed=True)
        self.tg.assert_not_awaited()

    async def test_forward_uses_topic_and_remembers_acknowledgement(self):
        source = SimpleNamespace(forum=False)
        destination = SimpleNamespace(forum=True)
        self.tg.get_messages.return_value = [message(1)]

        async def send(request):
            self.assertEqual(request.top_msg_id, 23)
            self.assertTrue(request.drop_author)
            return SimpleNamespace(updates=[types.UpdateMessageID(555, request.random_id[0])])

        self.tg.side_effect = send
        with patch('local_app.media_operations.managed_entity', new=AsyncMock(side_effect=[source, destination] * 2)), \
                patch('local_app.media_operations.resolve_topic', new=AsyncMock()) as topic:
            for _ in range(2):
                result = await self.operations.forward(-10010, None, -10020, 23, [1], hide_author=True, confirmed=True)
                self.assertEqual(result, 'sent')
        topic.assert_awaited_with(self.tg, destination, 23, writable=True)
        self.tg.assert_awaited_once()

    async def test_forward_does_not_resend_after_unknown_result(self):
        self.tg.get_messages.return_value = [message(1)]
        self.tg.side_effect = TimeoutError()
        entity = SimpleNamespace(forum=False)
        with patch('local_app.media_operations.managed_entity', new=AsyncMock(return_value=entity)):
            for _ in range(2):
                result = await self.operations.forward(-10010, None, -10020, None, [1], confirmed=True)
                self.assertEqual(result, 'uncertain')
        self.tg.assert_awaited_once()
