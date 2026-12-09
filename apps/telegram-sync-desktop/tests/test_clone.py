import unittest
from unittest.mock import AsyncMock, patch
from local_app.domain import UserError
import test_forward_jobs as fixtures

class CloneHistoryTests(fixtures.ForwardJobsTests):
    async def test_clone_discovers_full_history_without_entering_ids_and_never_repeats(self):
        self.transport.latest_id.return_value = 900
        self.transport.page.side_effect = [([1,2],2),([3,99,900],None)]
        job = await self.worker.create_clone(-11,None,-12,None,confirmed=True)
        row = await self.worker.detail(job)
        self.assertEqual((row['first_id'],row['last_id'],row['clone_history']), (1,900,1))
        await self.worker.run(job)
        self.assertEqual((await self.worker.detail(job))['success'],5)
        self.transport.latest_id.return_value = 999
        self.assertEqual(await self.worker.create_clone(-11,None,-12,None,confirmed=True),job)
        with self.assertRaises(UserError):
            await self.worker.repeat(job,confirmed=True)

    async def test_clone_confirmation_and_empty_source(self):
        with self.assertRaises(UserError):
            await self.worker.create_clone(-11,None,-12,None,confirmed=False)
        self.engine.connected.assert_not_awaited()
        self.transport.latest_id.return_value = None
        with self.assertRaises(UserError):
            await self.worker.create_clone(-11,None,-12,None,confirmed=True)
        self.assertEqual(await self.worker.history(),[])

    async def test_snapshot_is_bounded_and_uses_only_the_authorized_source(self):
        from local_app.forward_transport import ForwardTransport
        from types import SimpleNamespace
        self.tg.get_messages.return_value=[SimpleNamespace(id=123)]
        transport=ForwardTransport(self.tg,"source","dest",-11,None,None)
        self.assertEqual(await transport.latest_id(),123)
        self.tg.get_messages.assert_awaited_once_with("source",limit=1)

    async def test_previous_transfer_prevents_overlapping_full_history(self):
        await self.create([1,2,3])
        self.transport.latest_id.return_value=900
        with self.assertRaises(UserError):
            await self.worker.create_clone(-11,None,-12,None,confirmed=True)
