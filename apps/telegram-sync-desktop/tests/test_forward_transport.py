import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

from telethon import errors, types, utils

from local_app.domain import UserError
from local_app.forward_transport import ForwardTransport, WAIT_ERRORS


def entity(channel, number, *, forum=False):
    photo = types.ChatPhotoEmpty()
    now = datetime.now(timezone.utc)
    if channel:
        return types.Channel(number, 'Canal', photo, now, broadcast=True, forum=forum)
    return types.Chat(number, 'Grupo', photo, 3, now, 1)


class ForwardTransportTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.tg = AsyncMock()
        self.source, self.destination = entity(True, 12), entity(False, 21)
        self.tg.get_permissions.return_value = SimpleNamespace(is_creator=True, is_admin=True)
        self.tg.get_input_entity.side_effect = lambda chat: chat

    async def open(self, source_topic=None, destination_topic=None):
        self.tg.get_entity.side_effect = [self.source, self.destination]
        return await ForwardTransport.open(
            self.tg, utils.get_peer_id(self.source), source_topic,
            utils.get_peer_id(self.destination), destination_topic,
        )

    def message(self, number, **kwargs):
        return types.Message(number, types.PeerChannel(12), message='Teste', **kwargs)

    async def test_four_routes_confirm_items_from_random_ids_despite_reordered_updates(self):
        for source_channel in (True, False):
            for dest_channel in (True, False):
                with self.subTest(source=source_channel, destination=dest_channel):
                    self.source, self.destination = entity(source_channel, 12), entity(dest_channel, 21)
                    transport = await self.open()
                    self.tg.return_value = SimpleNamespace(updates=[
                        types.UpdateMessageID(84, 901), types.UpdateMessageID(99, 999),
                        types.UpdateMessageID(82, 900),
                    ])
                    receipts = await transport.send([7, 8], [900, 901], hide_author=True, preserve_captions=False)
                    req = self.tg.await_args.args[0]
                    self.assertEqual((req.id, req.random_id), ([7, 8], [900, 901]))
                    self.assertTrue(req.drop_author and req.drop_media_captions)
                    self.assertEqual(receipts, {7: 82, 8: 84})

    async def test_inspect_keeps_eligible_album_members_and_ignores_ineligible_rows(self):
        transport = await self.open()
        self.tg.get_messages.return_value = [
            self.message(7, grouped_id=123), None, self.message(9, noforwards=True),
            self.message(10, grouped_id=123), self.message(11, ttl_period=15),
            self.message(12),
        ]
        self.assertEqual(await transport.inspect([7, 8, 9, 10, 11, 12]), {7: 123, 10: 123, 12: None})

    async def test_range_pages_advance_across_other_topics_without_sending(self):
        transport = await self.open()
        transport.source_topic = 1

        async def rows(*args, **kwargs):
            self.assertEqual((kwargs['min_id'], kwargs['max_id'], kwargs['reverse']), (6, 201, True))
            yield self.message(9)
            yield self.message(120, reply_to=types.MessageReplyHeader(forum_topic=True, reply_to_top_id=20))
        self.tg.iter_messages = MagicMock(side_effect=rows)
        self.assertEqual(await transport.page(7, 200, 6, 2), ([9], 120))
        self.tg.assert_not_awaited()

    async def test_missing_receipt_never_counts_as_success_and_wait_remains_typed(self):
        transport = await self.open()
        self.tg.return_value = SimpleNamespace(updates=[])
        self.assertEqual(await transport.send([2], [100], hide_author=False, preserve_captions=True), {})
        self.tg.side_effect = errors.SlowModeWaitError(None, capture=16)
        with self.assertRaises(WAIT_ERRORS) as raised:
            await transport.send([2], [100], hide_author=False, preserve_captions=True)
        self.assertEqual(raised.exception.seconds, 16)

    async def test_member_can_read_source_and_publish_to_group(self):
        self.tg.get_permissions.return_value = SimpleNamespace(is_creator=False, is_admin=False, send_messages=True)
        await self.open()
        self.tg.get_permissions.assert_awaited_once_with(self.destination, 'me')

    async def test_group_write_restriction_is_enforced(self):
        self.tg.get_permissions.return_value = SimpleNamespace(is_creator=False, is_admin=False, send_messages=False)
        with self.assertRaisesRegex(UserError, 'publicar'):
            await self.open()

    async def test_access_and_invalid_options_prevent_send(self):
        with self.assertRaises(UserError):
            await ForwardTransport.open(self.tg, -123, 25, -123, 26)
        self.tg.get_entity.assert_not_awaited()
        self.destination = entity(True, 21)
        self.tg.get_permissions.return_value = SimpleNamespace(is_creator=False, is_admin=True, post_messages=False)
        with self.assertRaisesRegex(UserError, 'publicar'):
            await self.open()
        self.tg.get_permissions.return_value = SimpleNamespace(is_creator=True, is_admin=True)
        transport = await self.open()
        with self.assertRaises(UserError):
            await transport.send([7], [101], hide_author=False, preserve_captions=False)
        self.tg.assert_not_awaited()

    async def test_inspect_media_types_keeps_forwarded_content_and_rejects_another_chat(self):
        transport = await self.open()
        now = datetime.now(timezone.utc)
        media = [types.MessageMediaPhoto(photo=types.Photo(1, 2, b'', now, [], 2))]
        for mime, attrs in (
            ('video/mp4', []), ('audio/ogg', [types.DocumentAttributeAudio(12, voice=True)]),
            ('audio/mpeg', []), ('application/pdf', []), ('image/gif', []),
            ('image/webp', [types.DocumentAttributeSticker('ok', types.InputStickerSetEmpty())]),
        ):
            media.append(types.MessageMediaDocument(
                document=types.Document(len(media), 2, b'', now, mime, 34, 2, attrs),
            ))
        messages = [self.message(i, media=attachment) for i, attachment in enumerate(media, 1)]
        messages.append(self.message(8, fwd_from=types.MessageFwdHeader(now)))
        messages.append(types.Message(9, types.PeerChannel(51), message='Outro grupo'))
        self.tg.get_messages.return_value = messages
        self.assertEqual(await transport.inspect(list(range(1, 10))), dict.fromkeys(range(1, 9)))
        self.tg.download_media.assert_not_awaited()

    async def test_forum_requires_writable_topic_and_protected_source_is_blocked(self):
        self.destination = entity(True, 21, forum=True)
        with self.assertRaisesRegex(UserError, 'tópico'):
            await self.open()
        self.tg.return_value = SimpleNamespace(topics=[])
        with self.assertRaisesRegex(UserError, 'disponível'):
            await self.open(destination_topic=32)
        self.source.noforwards = True
        with self.assertRaisesRegex(UserError, 'protege'):
            await self.open(destination_topic=32)
