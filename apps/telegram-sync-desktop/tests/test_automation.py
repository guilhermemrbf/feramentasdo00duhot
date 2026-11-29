import asyncio
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from telethon import types

from local_app.automation import Automation, AutomationStore, replace_links
from local_app.automation_ui import parse_rules
from local_app.domain import UserError
from local_app.store import Store


class AutomationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        store = Store(Path(directory.name) / 'automation.db')
        self.addCleanup(store.close)
        self.telegram = SimpleNamespace(
            get_me=AsyncMock(return_value=SimpleNamespace(id=100)),
            get_messages=AsyncMock(return_value=[]),
            send_message=AsyncMock(return_value=SimpleNamespace(id=200)),
            send_file=AsyncMock(return_value=[
                SimpleNamespace(id=200), SimpleNamespace(id=201),
            ]),
            edit_message=AsyncMock(),
            iter_messages=self.messages,
        )
        self.entries = []
        self.engine = SimpleNamespace(
            store=store, connected=AsyncMock(return_value=self.telegram),
            lock=asyncio.Lock(),
        )
        self.automation = Automation(self.engine)
        self.automation.resolve = AsyncMock(side_effect=lambda _, channel, **kw: SimpleNamespace(title=channel))

    async def messages(self, *args, **kwargs):
        for message in self.entries:
            yield message

    def message(self, text='Olá', **kwargs):
        return types.Message(
            id=2, peer_id=types.PeerChannel(1), message=text,
            date=datetime.now(timezone.utc), **kwargs
        )

    async def create(self):
        return await self.automation.create('-100001', '-100002', {}, True)

    async def test_confirmed_copy_followed_by_edit(self):
        job = await self.create()
        self.entries = [self.message()]
        await self.automation.run(job['id'])
        self.telegram.send_message.assert_awaited_once()
        self.assertEqual(self.automation.db.row(job['id'])['copied'], 1)
        self.entries = []
        self.telegram.get_messages.return_value = [self.message('Depois')]
        await self.automation.run(job['id'])
        self.telegram.edit_message.assert_awaited_once()
        self.assertEqual(self.automation.db.row(job['id'])['edited'], 1)

    async def test_uncertain_send_is_never_repeated(self):
        job = await self.create()
        self.entries = [self.message()]
        self.telegram.send_message.side_effect = TimeoutError()
        await self.automation.run(job['id'])
        self.assertEqual(self.automation.db.row(job['id'])['state'], 'attention')
        with self.assertRaises(UserError):
            await self.automation.control(job['id'], 'resume')
        await self.automation.run(job['id'])
        self.telegram.send_message.assert_awaited_once()

    async def test_protected_messages_are_skipped(self):
        job = await self.create()
        self.entries = [self.message(noforwards=True)]
        await self.automation.run(job['id'])
        self.telegram.send_message.assert_not_awaited()
        self.assertEqual(self.automation.db.row(job['id'])['skipped'], 1)

    async def test_new_posts_route_to_selected_topic(self):
        with patch('local_app.explorer.resolve_topic', new_callable=AsyncMock) as topic:
            job = await self.automation.create('-100001', '-100002', {}, True, destination_topic=42)
            self.entries = [self.message()]
            await self.automation.run(job['id'])
            self.assertEqual(self.telegram.send_message.await_args.kwargs['reply_to'], 42)
            self.assertEqual(topic.await_count, 2)
            self.assertTrue(topic.await_args.kwargs['writable'])

    async def test_restart_with_unconfirmed_ledger_pauses_automatic_copy(self):
        job = await self.create()
        self.automation.db.reserve(job['id'], [self.message()])
        recovered = AutomationStore(self.engine.store)
        self.assertEqual(recovered.row(job['id'])['state'], 'attention')

    async def test_switching_account_does_not_use_old_rule(self):
        job = await self.create()
        self.entries = [self.message()]
        self.telegram.get_me.return_value.id = 101
        await self.automation.run(job['id'])
        self.telegram.send_message.assert_not_awaited()
        self.assertEqual(self.automation.db.row(job['id'])['state'], 'paused')

    def test_link_rule_parser_preserves_order_and_rejects_duplicates(self):
        rule = 'https://original.test → https://novo.test'
        self.assertEqual(parse_rules(rule), {'https://original.test': 'https://novo.test'})
        with self.assertRaises(UserError):
            parse_rules(rule + '\n' + rule)

    async def test_blocks_cycles_in_completed_configuration(self):
        await self.create()
        with self.assertRaises(UserError):
            await self.automation.create('-100002', '-100001', {}, True)

    def test_exact_https_url_replacement_keeps_utf16_offsets(self):
        text = '😀 https://a.test/p depois'
        entity = types.MessageEntityUrl(offset=3, length=len('https://a.test/p'))
        bold = types.MessageEntityBold(offset=20, length=6)
        result, converted = replace_links(text, [entity, bold], {'https://a.test/p': 'https://b.test/maior'})
        self.assertEqual(result, '😀 https://b.test/maior depois')
        self.assertEqual(converted[1].offset, bold.offset + len('https://b.test/maior') - entity.length)
        self.assertEqual(entity.length, len('https://a.test/p'))
