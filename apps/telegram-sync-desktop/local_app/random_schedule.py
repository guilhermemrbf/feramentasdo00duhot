"""Opt-in randomized reposts between managed chats. No automatic retries of uncertain sends."""
import hashlib
import json
import random
import secrets
import time
from telethon import types
from .domain import UserError
from .engine import safe_error
from .explorer import list_sources
from .media_operations import can_forward, media_file, managed_entity
from .forward_transport import ForwardTransport, WAIT_ERRORS

KINDS = ('photo','video','album','text')
INTERVALS = (15,30,60,120,240,1440)

def groups_from(messages):
    group=[]
    for msg in messages:
        if group and (not getattr(msg,'grouped_id',None) or msg.grouped_id!=getattr(group[0],'grouped_id',None)):
            yield group
            group=[]
        group.append(msg)
    if group:yield group

def choose_group(groups,rng=random):
    selected=None
    for count,group in enumerate(groups,1):
        if rng.randrange(count)==0:selected=group
    return selected

def fingerprint(group):
    values=[]
    for m in sorted(group,key=lambda m:m.id):
        media=getattr(m,'media',None)
        obj=getattr(media,'photo',None) or getattr(media,'document',None)
        values.append([m.message or '',getattr(obj,'id',None),[bytes(e).hex() for e in (m.entities or [])]])
    return hashlib.sha256(json.dumps(values,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()

def kind(group):
    if not all(can_forward(m) for m in group):return None
    if len(group)>1:return 'album' if all(media_file(m) and media_file(m).category in ('photo','video') for m in group) else None
    if getattr(group[0],'grouped_id',None):return None
    item=media_file(group[0])
    return item.category if item else 'text'

class ScheduleStore:
    def __init__(self,store):
        self.store=store
        with store.lock,store.conn:
            store.conn.executescript("""
            create table if not exists random_schedules (
              id integer primary key, owner text not null, source integer not null, destination integer not null,
              source_title text not null, destination_title text not null, minutes integer not null,
              bidirectional integer not null, avoid_existing integer not null, kinds text not null,
              state text not null, next_run real not null, turn integer not null default 0,
              sent integer not null default 0, note text not null default '');
            create table if not exists random_schedule_posts (
              owner text not null, source integer not null, destination integer not null, fingerprint text not null,
              job integer not null, ids text not null, result text, state text not null, created real not null,
              primary key(owner,destination,fingerprint));
            create table if not exists random_schedule_generated (
              owner text not null, peer integer not null, message_id integer not null,
              primary key(owner,peer,message_id));
            """)
            store.conn.execute("update random_schedules set state='paused',note='Retome manualmente após reabrir.' where state='active'")
            store.conn.execute("update random_schedules set state='attention',note='Envio incerto. Confira o destino; não será repetido.' where id in (select job from random_schedule_posts where state='sending')")
    def rows(self):
        with self.store.lock:return [dict(r) for r in self.store.conn.execute('select * from random_schedules order by id desc')]
    def row(self,job):
        with self.store.lock:
            r=self.store.conn.execute('select * from random_schedules where id=?',(job,)).fetchone()
        if not r:raise UserError('Automação não encontrada.')
        return dict(r)
    def create(self,owner,source,destination,source_title,destination_title,minutes,bidirectional,avoid_existing,kinds,now):
        if type(source) is not int or type(destination) is not int or source>=0 or destination>=0 or source==destination or minutes not in INTERVALS or not kinds or not set(kinds)<=set(KINDS):
            raise UserError('Configuração inválida.')
        with self.store.lock,self.store.conn:
            for r in self.rows():
                if r['owner']==owner and r['state']!='stopped' and {r['source'],r['destination']}=={source,destination}:
                    raise UserError('Já existe uma automação para esse par.')
            return self.store.conn.execute("insert into random_schedules(owner,source,destination,source_title,destination_title,minutes,bidirectional,avoid_existing,kinds,state,next_run) values(?,?,?,?,?,?,?,?,?,'active',?)",
                (owner,source,destination,source_title,destination_title,minutes,int(bidirectional),int(avoid_existing),json.dumps(kinds),now+minutes*60)).lastrowid
    def control(self,job,action,now):
        r=self.row(job)
        if action=='pause' and r['state']=='active':state='paused'
        elif action=='resume' and r['state']=='paused':state='active'
        elif action=='stop' and r['state'] in ('active','paused'):state='stopped'
        else:raise UserError('Ação indisponível para este estado.')
        self.status(job,state,'',now+r['minutes']*60)
    def status(self,job,state,note,next_run=0):
        with self.store.lock,self.store.conn:
            self.store.conn.execute('update random_schedules set state=?,note=?,next_run=? where id=?',(state,note,next_run,job))
    def pause_all(self):
        with self.store.lock,self.store.conn:self.store.conn.execute("update random_schedules set state='paused' where state='active'")
    def seen(self,owner,destination,key):
        with self.store.lock:return self.store.conn.execute('select 1 from random_schedule_posts where owner=? and destination=? and fingerprint=?',(owner,destination,key)).fetchone() is not None
    def source_seen(self,owner,source,destination,ids):
        wanted=set(ids)
        with self.store.lock:
            rows=self.store.conn.execute("select ids from random_schedule_posts where owner=? and source=? and destination=?",(owner,source,destination))
            return any(wanted.intersection(json.loads(row[0])) for row in rows)
    def generated(self,owner,peer,message_id):
        with self.store.lock:return self.store.conn.execute('select 1 from random_schedule_generated where owner=? and peer=? and message_id=?',(owner,peer,message_id)).fetchone() is not None
    def uncertain(self,owner):
        with self.store.lock:return self.store.conn.execute("select 1 from random_schedule_posts where owner=? and state='sending'",(owner,)).fetchone() is not None
    def reserve(self,job,owner,source,destination,key,ids,now):
        with self.store.lock,self.store.conn:
            self.store.conn.execute("insert into random_schedule_posts values(?,?,?,?,?,?,null,'sending',?)",(owner,source,destination,key,job,json.dumps(ids),now))
    def release(self,job,destination,key):
        with self.store.lock,self.store.conn:self.store.conn.execute("delete from random_schedule_posts where job=? and destination=? and fingerprint=? and state='sending'",(job,destination,key))
    def confirm(self,job,destination,key,mapping,now):
        r=self.row(job)
        with self.store.lock,self.store.conn:
            self.store.conn.execute("update random_schedule_posts set state='sent',result=? where job=? and destination=? and fingerprint=? and state='sending'",(json.dumps(mapping),job,destination,key))
            self.store.conn.executemany('insert or ignore into random_schedule_generated values(?,?,?)',[(r['owner'],destination,v) for v in mapping.values()])
            self.store.conn.execute("update random_schedules set sent=sent+1,turn=case when bidirectional then 1-turn else 0 end,next_run=?,note='Publicação confirmada.' where id=?",(now+r['minutes']*60,job))

async def history_groups(tg,entity):
    group=[]
    async for message in tg.iter_messages(entity,reverse=True):
        if group and (not getattr(message,'grouped_id',None) or message.grouped_id!=getattr(group[0],'grouped_id',None)):
            yield group
            group=[]
        group.append(message)
    if group:yield group

class RandomScheduler:
    def __init__(self,engine):
        self.engine=engine
        self.db=ScheduleStore(engine.store)
    async def sources(self):
        async with self.engine.lock:
            tg=await self.engine.connected()
            page=await list_sources(tg,destination_only=True,all_pages=True)
            return [s for s in page.items if not s.forum]
    async def create(self,source,destination,minutes,bidirectional,avoid_existing,kinds,confirmed):
        if not confirmed or source==destination:raise UserError('Confirme a autorização e selecione espaços diferentes.')
        async with self.engine.lock:
            tg=await self.engine.connected()
            a=await managed_entity(tg,source,origin=True)
            b=await managed_entity(tg,destination,origin=bidirectional)
            await managed_entity(tg,destination,origin=False)
            if bidirectional:await managed_entity(tg,source,origin=False)
            if getattr(a,'forum',False) or getattr(b,'forum',False):raise UserError('Grupos com tópicos não são suportados nesta versão.')
            owner=str((await tg.get_me()).id)
            if self.db.uncertain(owner):raise UserError('Existe um envio sem confirmação. Confira antes de iniciar outra automação.')
            return self.db.create(owner,source,destination,a.title,b.title,minutes,bidirectional,avoid_existing,kinds,time.time())
    async def control(self,job,action):
        async with self.engine.lock:
            if action=='resume':
                tg=await self.engine.connected()
                r=self.db.row(job)
                if str((await tg.get_me()).id)!=r['owner'] or self.db.uncertain(r['owner']):raise UserError('Confira a conta ou o envio pendente.')
            self.db.control(job,action,time.time())
    async def tick(self):
        if self.engine.lock.locked() or self.engine.stopping:return
        due=[r for r in self.db.rows() if r['state']=='active' and r['next_run']<=time.time()]
        if not due:return
        async with self.engine.lock:
            await self.run(min(due,key=lambda r:(r['next_run'],r['id']))['id'])
    async def run(self,job):
        r=self.db.row(job)
        if r['state']!='active':return
        source,dest=(r['destination'],r['source']) if r['turn'] else (r['source'],r['destination'])
        key=None
        reserved=False
        try:
            tg=await self.engine.connected()
            owner=str((await tg.get_me()).id)
            if owner!=r['owner'] or self.db.uncertain(owner):raise UserError('Confira a conta ou envio sem confirmação.')
            transport=await ForwardTransport.open(tg,source,None,dest,None)
            existing=set()
            if r['avoid_existing']:
                async for group in history_groups(tg,transport.destination):
                    if self.engine.stopping or self.db.row(job)['state']!='active':return
                    if kind(group):existing.add(fingerprint(group))
            selected=None
            count=0
            async for group in history_groups(tg,transport.source):
                if self.engine.stopping or self.db.row(job)['state']!='active':return
                if kind(group) not in json.loads(r['kinds']):continue
                if any(self.db.generated(owner,source,m.id) for m in group):continue
                digest=fingerprint(group)
                if digest in existing or self.db.seen(owner,dest,digest) or self.db.source_seen(owner,source,dest,[m.id for m in group]):continue
                count+=1
                if random.randrange(count)==0:selected=(group,digest)
            if not selected:
                # Move to the other direction even if this side is exhausted.
                with self.db.store.lock,self.db.store.conn:
                    self.db.store.conn.execute("update random_schedules set turn=case when bidirectional then 1-turn else 0 end,next_run=?,note='Sem publicação nova elegível.' where id=?",(time.time()+r['minutes']*60,job))
                return
            group,key=selected
            ids=sorted(m.id for m in group)
            inspected=await transport.inspect(ids)
            if set(inspected)!=set(ids):raise UserError('A publicação mudou ou está protegida.')
            if self.engine.stopping or self.db.row(job)['state']!='active':return
            self.db.reserve(job,owner,source,dest,key,ids,time.time())
            reserved=True
            keys=secrets.SystemRandom().sample(range(1,2**63-1),len(ids))
            mapping=await transport.send(ids,keys,hide_author=False,preserve_captions=True)
            if set(mapping)!=set(ids) or len(set(mapping.values()))!=len(ids):
                raise RuntimeError('Unconfirmed transfer')
            self.db.confirm(job,dest,key,mapping,time.time())
        except WAIT_ERRORS as exc:
            if reserved:self.db.release(job,dest,key)
            if self.db.row(job)['state']=='active':
                self.db.status(job,'active','Aguardando limite do Telegram.',time.time()+max(r['minutes']*60,exc.seconds))
        except Exception as exc:
            self.db.status(job,'attention' if reserved else 'paused','Envio sem confirmação; confira o destino.' if reserved else safe_error(exc))
        finally:self.engine.emit('refresh',None)