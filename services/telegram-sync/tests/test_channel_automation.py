import unittest
from contextlib import contextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from telethon import types

import channel_automation as automation


class AutomationTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.conn = MagicMock()
        self.job = {'id': 'job', 'rules': {'https://a.test': 'https://offer.example/path'}}

    @contextmanager
    def db(self):
        yield self.conn

    def test_rewrites_visible_and_hidden_links_with_utf16_offsets(self):
        original = '🎁 https://a.test oferta'
        offset = 3
        link = types.MessageEntityUrl(offset, len('https://a.test'))
        bold = types.MessageEntityBold(18, 6)
        hidden = types.MessageEntityTextUrl(18, 6, 'https://a.test')
        text, entities = automation.replace_links(original, [link, bold, hidden], self.job['rules'])
        self.assertEqual(text, '🎁 https://offer.example/path oferta')
        self.assertEqual(entities[0].length, len('https://offer.example/path'))
        self.assertEqual(entities[1].offset, 4 + len('https://offer.example/path'))
        self.assertEqual(entities[2].url, 'https://offer.example/path')
        self.assertEqual(hidden.url, 'https://a.test')

    def test_keeps_albums_and_rejects_non_https_rules(self):
        a, b, c = (SimpleNamespace(grouped_id=i) for i in [10, 10, None])
        self.assertEqual(automation.batches([a, b, c]), [[a,b], [c]])
        with self.assertRaises(ValueError):
            automation.rules_dict([SimpleNamespace(original='https://a.test', replacement='http://b.test')])

    async def test_reserves_before_sending_and_preserves_destination_id(self):
        self.conn.execute.return_value.fetchall.return_value = []
        telegram = AsyncMock()
        telegram.send_message.return_value = SimpleNamespace(id=350)
        post = SimpleNamespace(id=20, message='Oferta', media=None, entities=[], photo=None, document=None)
        self.assertTrue(await automation.publish(telegram, 'destino', [post], self.job, self.db))
        self.conn.cursor.return_value.__enter__.return_value.executemany.assert_called()
        params = self.conn.cursor.return_value.__enter__.return_value.executemany.call_args.args[1]
        self.assertEqual(params, [(350, 'job', 20)])
        telegram.send_message.assert_awaited_once()

    async def test_unconfirmed_reservation_is_not_reposted(self):
        self.conn.execute.return_value.fetchall.return_value = [{'source_id': 20}]
        telegram = AsyncMock()
        post = SimpleNamespace(id=20, message='Oferta', media=None, entities=[])
        with self.assertRaises(automation.SendUncertain):
            await automation.publish(telegram, 'destino', [post], self.job, self.db)
        telegram.send_message.assert_not_awaited()

    async def test_edits_use_mapped_destination_instead_of_reposting(self):
        self.conn.execute.return_value.fetchall.return_value = [
            {'source_id': 20, 'destination_id': 350, 'source_version': 'old'},
        ]
        telegram = AsyncMock()
        updated = SimpleNamespace(id=20, message='Oferta revisada', media=None, entities=[], photo=None, document=None)
        telegram.get_messages.return_value = [updated]
        with patch.object(automation, 'eligible', return_value=True):
            await automation.review_edits(telegram, 'origem', 'destino', self.job, self.db)
        self.assertEqual(telegram.edit_message.await_args.args, ('destino', 350))
        self.assertEqual(telegram.edit_message.await_args.kwargs['text'], 'Oferta revisada')
        telegram.send_message.assert_not_awaited()
