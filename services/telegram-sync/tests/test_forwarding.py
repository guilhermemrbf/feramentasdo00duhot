import unittest
import uuid
from contextlib import contextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi import HTTPException
from telethon import types

import forwarding


class ForwardTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.cmd = SimpleNamespace(confirmed=True, requestId=uuid.uuid4(), sourceId='-101',
                                   destinationId='-102', connectionId=uuid.uuid4(),
                                   messageIds=[20, 10, 20], hideAuthor=True)
        self.conn = MagicMock()
        self.db_result = self.conn.execute.return_value.fetchone
        self.db_result.side_effect = [None, {'request_id': self.cmd.requestId}]
        self.telegram = AsyncMock()
        self.telegram.get_messages.return_value = [object(), object()]

    @contextmanager
    def db(self):
        yield self.conn

    async def test_preserves_captions_and_uses_official_author_flag(self):
        async def confirm(request):
            return SimpleNamespace(updates=[
                types.UpdateMessageID(id=900 + i, random_id=key)
                for i, key in enumerate(request.random_id)
            ])
        self.telegram.side_effect = confirm
        with patch.object(forwarding, 'managed_peer', side_effect=[('origin', None), ('destination', None)]), \
                patch.object(forwarding, 'media', return_value={'category': 'photo'}):
            result = await forwarding.forward(self.telegram, self.cmd, None, self.db, 'owner')
        self.assertEqual(result, {'forwardStatus': 'sent', 'count': 2})
        request = self.telegram.await_args.args[0]
        self.assertEqual(request.id, [10, 20])
        self.assertEqual(len(set(request.random_id)), 2)
        self.assertTrue(request.drop_author)
        self.assertFalse(request.drop_media_captions)
        self.assertEqual(self.conn.execute.call_args.args[1][0], 'sent')

    async def test_send_uncertain_is_not_reissued_for_same_request(self):
        self.telegram.side_effect = TimeoutError
        with patch.object(forwarding, 'managed_peer', side_effect=[('origin', None), ('destination', None)]), \
                patch.object(forwarding, 'media', return_value={'category': 'photo'}):
            first = await forwarding.forward(self.telegram, self.cmd, None, self.db, 'owner')
        payload = {
            'connection': str(self.cmd.connectionId), 'source': '-101', 'destination': '-102',
            'ids': [10, 20], 'hideAuthor': True,
        }
        self.db_result.side_effect = None
        self.db_result.return_value = {'payload': payload, 'status': 'uncertain'}
        repeat = await forwarding.forward(self.telegram, self.cmd, None, self.db, 'owner')
        self.assertEqual(first, {'forwardStatus': 'uncertain'})
        self.assertEqual(first, repeat)
        self.telegram.assert_awaited_once()

    async def test_rejects_same_group_and_protected_media(self):
        destination = self.cmd.destinationId
        self.cmd.destinationId = self.cmd.sourceId
        with self.assertRaises(HTTPException) as caught:
            await forwarding.forward(self.telegram, self.cmd, None, self.db, 'owner')
        self.assertEqual(caught.exception.status_code, 400)
        self.cmd.destinationId = destination
        with patch.object(forwarding, 'managed_peer', side_effect=[('a', None), ('b', None)]), \
                patch.object(forwarding, 'media', return_value=None):
            with self.assertRaises(HTTPException) as caught:
                await forwarding.forward(self.telegram, self.cmd, None, self.db, 'owner')
        self.assertEqual(caught.exception.status_code, 409)
        self.telegram.assert_not_awaited()

    async def test_requires_admin_for_origin_or_destination(self):
        self.telegram.get_entity.return_value = SimpleNamespace(noforwards=False)
        self.telegram.get_permissions.return_value = SimpleNamespace(is_creator=False, is_admin=False)
        for origin in (True, False):
            with self.assertRaises(HTTPException) as caught:
                await forwarding.managed_peer(self.telegram, '-10', AsyncMock(), origin=origin)
            self.assertEqual(caught.exception.status_code, 403)
