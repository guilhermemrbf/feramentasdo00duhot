import asyncio
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from telethon.errors import FloodWaitError
from local_app.domain import UserError
from local_app.store import Store


class ForwardJobsTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        from local_app.forward_jobs import ForwardJobs
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        store = Store(Path(directory.name) / 'local.db')
        self.addCleanup(store.close)
        self.tg = AsyncMock()
        self.tg.get_me.return_value = SimpleNamespace(id=42)
        self.engine = SimpleNamespace(store=store, connected=AsyncMock(return_value=self.tg),
                                      lock=asyncio.Lock(), stopping=False, telegram_id='42',
                                      verify_license=AsyncMock())
        self.worker = ForwardJobs(self.engine)
        self.transport = AsyncMock()
        self.transport.inspect.side_effect = lambda ids: {i: (15 if i in (2,3) else None) for i in ids if i != 4}
        self.transport.send.side_effect = lambda ids, random_ids, **kw: {i: i+100 for i in ids}
        self.enterContext(patch('local_app.forward_jobs.ForwardTransport.open', AsyncMock(return_value=self.transport)))
        self.enterContext(patch('local_app.forward_jobs.SEND_INTERVAL', 0))

    async def create(self, ids=None, **kw):
        return await self.worker.create(-11, None, -12, None, ids, confirmed=True, **kw)

    async def test_order_album_errors_receipts_and_repeat(self):
        job = await self.create([5,4,3,2,1])
        self.assertEqual(await self.create([1,2,3,4,5]), job)
        await self.worker.run(job)
        detail = await self.worker.detail(job)
        self.assertEqual((detail['status'], detail['success'], detail['errors']), ('partial',4,1))
        self.assertEqual(await self.create([1,2,3,4,5]),job)
        self.assertEqual([list(call.args[0]) for call in self.transport.send.await_args_list], [[1],[2,3],[5]])
        self.assertEqual([i['destination_message_id'] for i in detail['items']], [101,102,103,None,105])
        failures = await self.worker.detail(job,only_errors=True)
        self.assertEqual([item['source_message_id'] for item in failures['items']],[4])
        self.assertNotEqual(await self.worker.repeat(job, confirmed=True), job)

    async def test_range_pages_and_permissions(self):
        self.transport.page.side_effect = [([1,2],2), ([3,99],None)]
        job = await self.create(first_id=1,last_id=1000000)
        await self.worker.run(job)
        self.assertEqual((await self.worker.detail(job))['success'],4)
        self.tg.get_me.return_value = SimpleNamespace(id=50)
        self.engine.telegram_id = '50'
        self.assertEqual(await self.worker.history(), [])
        with self.assertRaises(UserError):
            await self.worker.detail(job)

    async def test_cancel_in_flight_and_resume_pause(self):
        job = await self.create([1,2,3])
        await self.worker.pause(job)
        await self.worker.run(job)
        self.transport.send.assert_not_awaited()
        await self.worker.resume(job)
        async def send(ids, random_ids, **kw):
            await self.worker.cancel(job)
            return {ids[0]:101}
        self.transport.send.side_effect = send
        await self.worker.run(job)
        detail = await self.worker.detail(job)
        self.assertEqual((detail['status'],detail['success']), ('cancelled',1))
        self.transport.send.assert_awaited_once()

    async def test_flood_wait_and_uncertain_delivery(self):
        job = await self.create([1,5])
        self.transport.send.side_effect = [FloodWaitError(None,capture=0), {1:101}, TimeoutError()]
        await self.worker.run(job)
        self.assertEqual(self.transport.send.await_count, 3)
        self.assertEqual(self.transport.send.await_args_list[0].args[1], self.transport.send.await_args_list[1].args[1])
        self.assertEqual([i['status'] for i in (await self.worker.detail(job))['items']], ['sent','uncertain'])

    async def test_invalid_requests_never_connect(self):
        for options in ({'message_ids':[0]}, {'first_id':10, 'last_id':9}, {'message_ids':[1], 'preserve_captions':False, 'hide_author':False}):
            with self.assertRaises(UserError):
                await self.worker.create(-11,None,-12,None,confirmed=True,**options)
        self.engine.connected.assert_not_awaited()

    async def test_repeat_persists_valid_native_random_ids(self):
        job = await self.create(list(range(1,101)))
        await self.worker.cancel(job)
        new = await self.worker.repeat(job,confirmed=True)
        keys = [r[0] for r in self.worker.db.execute('select random_id from forward_job_items where job_id=?',(new,))]
        self.assertEqual(len(set(keys)),100)
        self.assertTrue(all(0 < key < 2**63 for key in keys))

    async def test_restart_preserves_sent_and_flags_unacknowledged(self):
        from local_app.forward_jobs import ForwardJobs
        job = await self.create([1,2,3])
        with self.worker.db:
            self.worker.db.execute("update forward_jobs set status='running',processed=1,success=1 where id=?",(job,))
            self.worker.db.execute("update forward_job_items set status='sent',destination_message_id=101 where job_id=? and source_message_id=1",(job,))
            self.worker.db.execute("update forward_job_items set status='sending' where job_id=? and source_message_id=2",(job,))
        worker = ForwardJobs(self.engine)
        self.assertEqual((await worker.detail(job))['status'],'paused')
        await worker.resume(job)
        await worker.run(job)
        result = await worker.detail(job)
        self.assertEqual(result['processed'],3)
        self.assertEqual([i['status'] for i in result['items']],['sent','uncertain','sent'])
        self.assertEqual(self.transport.send.await_args.args[0],[3])

    async def test_unexpected_send_interruption_is_reviewable_before_reopening(self):
        job = await self.create([1])
        self.transport.send.side_effect = RuntimeError('private payload')
        await self.worker.run(job)
        result = await self.worker.detail(job)
        self.assertEqual(result['items'][0]['status'],'uncertain')
        self.assertEqual(result['errors'],1)
        self.assertNotIn('private payload',str(result))
