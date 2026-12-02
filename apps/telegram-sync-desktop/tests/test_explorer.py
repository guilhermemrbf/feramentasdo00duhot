import unittest
from datetime import datetime, timezone
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import AsyncMock

from PIL import Image
from telethon import types, utils

from local_app.domain import UserError
from local_app.explorer import (
    is_protected, iter_messages, list_recent_media, list_sources, list_topics,
    media_preview, message_in_topic, preview_thumbnail, resolve_source, resolve_topic,
)


NOW = datetime(2026, 11, 29, tzinfo=timezone.utc)


def group(id=7, **overrides):
    flags = {'megagroup': True, 'forum': True, **overrides}
    return types.Channel(id, 'Grupo de teste', types.ChatPhotoEmpty(), NOW, **flags)


def topic(id=8, title='Mídias', **flags):
    return types.ForumTopic(id, NOW, title, 0, id * 10, 0, 0, 0, 0, 0,
                           types.PeerUser(1), types.PeerNotifySettings(), **flags)


def photo(id=30, **overrides):
    thumbs = [types.PhotoSize('small', 120, 80, 5000), types.PhotoSize('large', 1200, 800, 300000)]
    return SimpleNamespace(
        **{'id': id, 'date': NOW, 'message': 'Legenda', 'media': types.MessageMediaPhoto(
            photo=types.Photo(id, 1, b'', NOW, thumbs, 2)),
           'file': SimpleNamespace(name='foto.jpg', size=900000),
           **overrides}
    )


class Telegram:
    def __init__(self, channel):
        self.channel = channel
        self.get_entity = AsyncMock(return_value=channel)
        self.get_messages = AsyncMock(return_value=None)
        self.download_media = AsyncMock(return_value=None)
        self.requests = []
        self.dialogs = [types.User(22, first_name='Uma pessoa'), channel]
        self.messages = []
        self.topics = [topic()]

    async def iter_dialogs(self, **_options):
        for entity in self.dialogs:
            yield SimpleNamespace(entity=entity)

    async def iter_messages(self, _channel, **options):
        self.message_options = options
        for message in self.messages[:options.get('limit', len(self.messages))]:
            yield message

    async def __call__(self, request):
        self.requests.append(request)
        return SimpleNamespace(topics=self.topics,
                               messages=[SimpleNamespace(id=item.top_message, date=NOW) for item in self.topics])


class ExplorerTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.channel = group()
        self.peer = utils.get_peer_id(self.channel)
        self.tg = Telegram(self.channel)

    async def test_groups_are_paged_and_no_private_conversations_leak(self):
        self.tg.dialogs += [group(8, username='segundo', noforwards=True), group(9, left=True)]
        first = await list_sources(self.tg, limit=1)
        self.assertEqual(first.items[0].peer_id, self.peer)
        self.assertEqual(first.next_offset, 1)
        second = await list_sources(self.tg, limit=1, offset=first.next_offset)
        self.assertEqual(second.items[0].username, 'segundo')
        self.assertTrue(second.items[0].protected)
        self.assertIsNone(second.next_offset)

    async def test_destinations_include_writable_groups_and_exclude_read_only_channels(self):
        self.tg.dialogs = [group(1), group(2, broadcast=True, admin_rights=types.ChatAdminRights(change_info=True)), group(3, creator=True)]
        result = await list_sources(self.tg, destination_only=True)
        self.assertEqual([item.peer_id for item in result.items], [utils.get_peer_id(self.tg.dialogs[index]) for index in (0, 2)])

    async def test_private_group_resolution_uses_the_same_account_dialogs(self):
        self.tg.get_entity.side_effect = ValueError
        self.assertIs(await resolve_source(self.tg, self.peer), self.channel)
        with self.assertRaises(UserError):
            await resolve_source(self.tg, -99999)
        with self.assertRaises(UserError):
            await resolve_source(self.tg, 22)

    async def test_protected_groups_can_list_topics_but_cannot_read_media(self):
        channel = group(noforwards=True)
        self.tg.get_entity.return_value = channel
        self.assertIs(await resolve_source(self.tg, self.peer, allow_protected=True), channel)
        with self.assertRaises(UserError):
            await list_recent_media(self.tg, self.peer, 8)
        self.assertEqual((await list_topics(self.tg, self.peer)).items[0].id, 8)

    async def test_topics_search_and_cursor(self):
        page = await list_topics(self.tg, self.peer, search='  mídias ')
        self.assertEqual(self.tg.requests[-1].q, 'mídias')
        self.assertEqual(page.items[0].title, 'Mídias')
        self.assertEqual(page.next_offset.date, NOW)
        next_page = await list_topics(self.tg, self.peer, offset=page.next_offset)
        self.assertEqual(self.tg.requests[-1].offset_id, 80)
        self.assertIsNone(next_page.next_offset)
        self.tg.topics = [topic(closed=True)]
        with self.assertRaises(UserError):
            await resolve_topic(self.tg, self.channel, 8, writable=True)

    async def test_topic_validation_and_thread_filter(self):
        direct = types.MessageReplyHeader(forum_topic=True, reply_to_msg_id=8)
        nested = types.MessageReplyHeader(forum_topic=True, reply_to_msg_id=22, reply_to_top_id=8)
        self.tg.messages = [photo(30, reply_to=direct), photo(29, reply_to=nested), photo(28)]
        result = [message.id async for message in iter_messages(self.tg, self.peer, 8)]
        self.assertEqual(self.tg.message_options['reply_to'], 8)
        self.assertEqual(result, [30, 29])
        self.assertTrue(message_in_topic(photo(28), 1))
        self.assertFalse(message_in_topic(photo(30, reply_to=nested), 1))

    async def test_preview_ignores_timed_media_and_retains_scan_cursor(self):
        self.tg.topics = [topic(1, 'Geral')]
        other_topic = types.MessageReplyHeader(forum_topic=True, reply_to_msg_id=8)
        self.tg.messages = [photo(id, reply_to=other_topic) for id in range(100, 19, -1)]
        page = await list_recent_media(self.tg, self.peer, 1)
        self.assertEqual(page.items, ())
        self.assertEqual(page.next_offset, 21)
        self.tg.messages = [photo(10), photo(9, ttl_period=60), photo(8, noforwards=True)]
        page = await list_recent_media(self.tg, self.peer)
        self.assertEqual([item.id for item in page.items], [10])
        self.assertEqual(page.items[0].caption, 'Legenda')
        self.assertTrue(is_protected(self.tg.messages[1]))
        self.assertIsNone(media_preview(self.tg.messages[2]))

    async def test_thumbnail_is_local_and_bounded(self):
        self.tg.get_messages.return_value = photo()
        with BytesIO() as data:
            Image.new('RGB', (300, 200), (60, 80, 60)).save(data, format='JPEG')
            self.tg.download_media.return_value = data.getvalue()
        thumbnail = await preview_thumbnail(self.tg, self.peer, None, 30)
        with Image.open(BytesIO(thumbnail)) as png:
            self.assertEqual(png.format, 'PNG')
            self.assertLessEqual(png.width, 260)
            self.assertLessEqual(png.height, 150)
        self.assertEqual(self.tg.download_media.await_args.kwargs['thumb'].type, 'small')
        self.tg.get_messages.return_value.media.spoiler = True
        self.tg.download_media.reset_mock()
        self.assertIsNone(await preview_thumbnail(self.tg, self.peer, None, 30))
        self.tg.download_media.assert_not_called()


if __name__ == '__main__':
    unittest.main()
