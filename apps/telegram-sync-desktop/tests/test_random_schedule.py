import unittest
import random
from types import SimpleNamespace
from local_app.store import Store
from local_app.random_schedule import ScheduleStore, choose_group, groups_from, fingerprint

class ScheduleTests(unittest.TestCase):
    def setUp(self):
        self.store=Store(':memory:')
        self.addCleanup(self.store.close)
        self.db=ScheduleStore(self.store)
    def test_intervals_and_route_uniqueness(self):
        job=self.db.create('1',-11,-22,'A','B',30,False,False,('text',),100)
        self.assertEqual(self.db.row(job)['next_run'],1900)
        with self.assertRaises(Exception):
            self.db.create('1',-11,-22,'A','B',30,False,False,('text',),100)
        with self.assertRaises(Exception):
            self.db.create('1',-11,-11,'A','A',30,False,False,('text',),100)
    def test_persisted_no_repeat_and_anti_loop(self):
        job=self.db.create('1',-11,-22,'A','B',30,True,False,('text',),100)
        self.db.reserve(job,'1',-11,-22,'abc',[10],100)
        self.db.confirm(job,-22,'abc',{10:20},101)
        self.assertTrue(self.db.seen('1',-22,'abc'))
        self.assertTrue(self.db.generated('1',-22,20))
        self.assertEqual(self.db.row(job)['turn'],1)
        self.assertEqual(self.db.row(job)['next_run'],1901)
        self.assertEqual(self.db.row(job)['sent'],1)
    def test_uncertain_send_pauses_and_cannot_resume(self):
        job=self.db.create('1',-11,-22,'A','B',60,False,False,('text',),100)
        self.db.reserve(job,'1',-11,-22,'abc',[10],100)
        ScheduleStore(self.store)
        self.assertEqual(self.db.row(job)['state'],'attention')
        with self.assertRaises(Exception):self.db.control(job,'resume',200)
    def test_uniform_selection_and_exhaustion(self):
        self.assertIsNone(choose_group([],random.Random(1)))
        self.assertIn(choose_group([[1],[2],[3]],random.Random(1)),[[1],[2],[3]])
    def test_album_preserved(self):
        a=[SimpleNamespace(id=1,grouped_id=8),SimpleNamespace(id=2,grouped_id=8),SimpleNamespace(id=3,grouped_id=None)]
        self.assertEqual([[m.id for m in g] for g in groups_from(a)],[[1,2],[3]])
    def test_fingerprint_ignores_message_id(self):
        def msg(i):return SimpleNamespace(id=i,message='hello',media=None,entities=[])
        self.assertEqual(fingerprint([msg(1)]),fingerprint([msg(2)]))

import asyncio
from datetime import datetime, timezone
from unittest.mock import AsyncMock, Mock, patch
from telethon import types, errors
from local_app.random_schedule import RandomScheduler

class WorkerTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.store=Store(':memory:');self.addCleanup(self.store.close)
        self.tg=AsyncMock()
        self.tg.get_me.return_value=SimpleNamespace(id=42)
        self.engine=SimpleNamespace(store=self.store,connected=AsyncMock(return_value=self.tg),lock=asyncio.Lock(),stopping=False,emit=Mock())
        self.worker=RandomScheduler(self.engine)
        self.transport=AsyncMock(source=-11,destination=-22)
        self.transport.inspect.side_effect=lambda ids:{i:None for i in ids}
        self.transport.send.side_effect=lambda ids,keys,**kw:{i:i+100 for i in ids}
        async def groups(tg,peer):
            for m in self.messages.get(peer,[]):yield [m]
        self.messages={-11:[self.message(1,'one'),self.message(2,'two')],-22:[self.message(3,'three')]}
        self.enterContext(patch('local_app.random_schedule.history_groups',groups))
        async def open_transport(tg,source,st,destination,dt):
            self.transport.source=source;self.transport.destination=destination
            return self.transport
        self.enterContext(patch('local_app.random_schedule.ForwardTransport.open',side_effect=open_transport))
    def message(self,mid,text,protected=False):
        return types.Message(id=mid,peer_id=types.PeerChannel(11),date=datetime.now(timezone.utc),message=text,noforwards=protected)
    def job(self,both=False,avoid=False):
        return self.worker.db.create('42',-11,-22,'A','B',30,both,avoid,('text',),0)
    async def test_sends_single_post_and_exhaustion_never_repeats(self):
        j=self.job()
        await self.worker.run(j);await self.worker.run(j);await self.worker.run(j)
        self.assertEqual(self.transport.send.await_count,2)
        self.assertEqual({tuple(c.args[0]) for c in self.transport.send.await_args_list},{(1,),(2,)})
        self.assertEqual(self.worker.db.row(j)['sent'],2)
    async def test_hide_author_preserve_caption_in_both_directions(self):
        job=self.job(True)
        await self.worker.run(job)
        await self.worker.run(job)
        self.assertEqual(self.transport.send.await_count,2)
        for call in self.transport.send.await_args_list:
            self.assertIs(call.kwargs['hide_author'],True)
            self.assertIs(call.kwargs['preserve_captions'],True)

    async def test_edited_source_is_not_repeated(self):
        j=self.job();self.messages[-11]=[self.message(1,'old')]
        await self.worker.run(j)
        self.messages[-11]=[self.message(1,'edited')]
        await self.worker.run(j)
        self.assertEqual(self.transport.send.await_count,1)
    async def test_alternates_and_excludes_generated_post(self):
        j=self.job(True)
        await self.worker.run(j)
        generated=self.transport.send.await_args.args[0][0]+100
        self.messages[-22].append(self.message(generated,'copied'))
        await self.worker.run(j)
        self.assertEqual(self.transport.send.await_args.args[0],[3])
        self.assertEqual(self.worker.db.row(j)['turn'],0)
    async def test_existing_and_protected_are_skipped(self):
        self.messages[-22]=[self.message(99,'one')]
        self.messages[-11].append(self.message(9,'protected',True))
        j=self.job(avoid=True)
        await self.worker.run(j)
        self.assertEqual(self.transport.send.await_args.args[0],[2])
    async def test_timeout_is_never_retried(self):
        j=self.job();self.transport.send.side_effect=TimeoutError()
        await self.worker.run(j);await self.worker.run(j)
        self.assertEqual(self.transport.send.await_count,1)
        self.assertEqual(self.worker.db.row(j)['state'],'attention')
    async def test_flood_wait_respects_delay_and_owner(self):
        j=self.job();self.transport.send.side_effect=errors.FloodWaitError(None,capture=3600)
        await self.worker.run(j)
        self.assertGreaterEqual(self.worker.db.row(j)['next_run'],__import__('time').time()+3598)
        self.assertFalse(self.worker.db.uncertain('42'))
        self.tg.get_me.return_value=SimpleNamespace(id=99)
        await self.worker.run(j)
        self.assertEqual(self.transport.send.await_count,1)
        self.assertEqual(self.worker.db.row(j)['state'],'paused')
