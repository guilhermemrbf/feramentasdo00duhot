"""Durable, explicitly confirmed transfers on the desktop's existing Telegram session."""
import asyncio
import hashlib
import json
import secrets
import time
from itertools import groupby

from telethon import errors

from .domain import UserError
from .engine import safe_error
from .forward_transport import ForwardTransport, WAIT_ERRORS
from .media_operations import validate_source
from .store import now

SEND_INTERVAL = 1.0
PAGE = 100
MAX_ATTEMPTS = 3
UNKNOWN = 'Envio sem confirmação. Confira o destino antes de repetir.'
MISSING = 'Mensagem removida, protegida, indisponível ou fora do tópico.'


def valid_id(value):
    return type(value) is int and 0 < value <= 2147483647


class ForwardJobs:
    def __init__(self, engine):
        self.engine = engine
        self.store = engine.store
        self.db = self.store.conn
        self.serial = asyncio.Lock()
        self.active_owner = None
        with self.store.lock, self.db:
            self.db.executescript("""
                create table if not exists forward_jobs (
                    id integer primary key, owner text not null, fingerprint text not null,
                    source_id integer not null, topic_id integer, destination_id integer not null,
                    destination_topic integer, source_name text not null, destination_name text not null,
                    first_id integer, last_id integer, cursor integer not null default 0,
                    hide_author integer not null, preserve_captions integer not null, preserve_albums integer not null,
                    discovered integer not null, status text not null default 'pending', error text,
                    total integer not null default 0, processed integer not null default 0,
                    success integer not null default 0, errors integer not null default 0,
                    created_at text not null, started_at text, completed_at text
                );
                create index if not exists forward_history on forward_jobs(owner,id);
                create index if not exists forward_duplicates on forward_jobs(owner,fingerprint,id);
                create table if not exists forward_job_items (
                    job_id integer not null references forward_jobs(id) on delete cascade,
                    source_message_id integer not null, destination_message_id integer, random_id integer not null,
                    status text not null default 'pending', attempts integer not null default 0,
                    error text, processed_at text, primary key(job_id,source_message_id)
                );
                create index if not exists forward_pending on forward_job_items(job_id,status,source_message_id);
                create table if not exists forward_limits (owner text primary key, until_time real not null);
            """)
            if 'clone_history' not in {r[1] for r in self.db.execute('pragma table_info(forward_jobs)')}:
                self.db.execute('alter table forward_jobs add column clone_history integer not null default 0')
            # The desktop enforces a single process. On reopening, a request in flight
            # may already have reached Telegram, even if SQLite has no receipt.
            interrupted = self.db.execute("select job_id,count(*) from forward_job_items where status='sending' group by job_id").fetchall()
            for job, count in interrupted:
                self.db.execute("update forward_jobs set processed=processed+?,errors=errors+? where id=?", (count,count,job))
            self.db.execute("update forward_job_items set status='uncertain',error=?,processed_at=? where status='sending'", (UNKNOWN,now()))
            self.db.execute("update forward_jobs set status='paused' where status in ('running','pending')")

    async def _identity(self):
        # The worker holds the engine lock during an RPC. Polls and controls must
        # remain responsive even when Telegram has not acknowledged that request.
        if self.active_owner and self.active_owner == self.engine.telegram_id:
            return self.active_owner
        async with self.engine.lock:
            tg = await self.engine.connected(force=False)
            return str((await tg.get_me()).id)

    def _row(self, job, owner):
        with self.store.lock:
            row = self.db.execute('select * from forward_jobs where id=? and owner=?', (job, owner)).fetchone()
        if not row:
            raise UserError('Operação indisponível para a conta conectada.')
        return dict(row)

    async def history(self, offset=0, limit=100, *, clones_only=False):
        owner = await self._identity()
        with self.store.lock:
            return [dict(r) for r in self.db.execute(
                'select * from forward_jobs where owner=? and (?=0 or clone_history=1) order by id desc limit ? offset ?',
                (owner,int(clones_only),min(100,max(1,limit)),max(0,offset)))]

    async def detail(self, job_id, offset=0, limit=100, only_errors=False):
        row = self._row(job_id, await self._identity())
        condition = "and status in ('failed','uncertain')" if only_errors else ''
        with self.store.lock:
            row['items'] = [dict(r) for r in self.db.execute(f"""
                select source_message_id,destination_message_id,status,error,processed_at,attempts
                from forward_job_items where job_id=? {condition} order by source_message_id limit ? offset ?
            """, (job_id,min(100,max(1,limit)),max(0,offset)))]
        return row

    def _insert_items(self, job, ids):
        self.db.executemany('insert into forward_job_items(job_id,source_message_id,random_id) values (?,?,?)',
                            ((job,i,secrets.randbelow(2**63-1)+1) for i in ids))

    async def create_clone(self, source_id, topic_id, destination_id, destination_topic, *, confirmed=False, source_name='', destination_name=''):
        validate_source(source_id, topic_id)
        validate_source(destination_id, destination_topic)
        if not confirmed or source_id == destination_id:
            raise UserError('Confirme a clonagem e escolha um destino diferente da origem.')
        async with self.engine.lock:
            tg = await self.engine.connected()
            owner = str((await tg.get_me()).id)
            transport = await ForwardTransport.open(tg,source_id,topic_id,destination_id,destination_topic)
            with self.store.lock:
                existing = self.db.execute('select id,clone_history from forward_jobs where owner=? and source_id=? and topic_id is ? and destination_id=? and destination_topic is ? order by id desc limit 1',(owner,source_id,topic_id,destination_id,destination_topic)).fetchone()
            if existing:
                if existing['clone_history']:
                    return existing['id']
                raise UserError('Já existe transferência entre estes espaços. Confira o destino e escolha outro para evitar duplicação.')
            last_id = await transport.latest_id()
            if not valid_id(last_id):
                raise UserError('Não há histórico disponível para clonar.')
        return await self.create(source_id,topic_id,destination_id,destination_topic,first_id=1,last_id=last_id,confirmed=True,source_name=source_name,destination_name=destination_name,clone_history=True)

    async def create(self, source_id, topic_id, destination_id, destination_topic, message_ids=None, *,
                     first_id=None, last_id=None, hide_author=True, preserve_captions=True,
                     preserve_albums=True, confirmed=False, source_name='', destination_name='', clone_history=False):
        validate_source(source_id, topic_id)
        validate_source(destination_id, destination_topic)
        if not confirmed or source_id == destination_id:
            raise UserError('Confirme a operação e escolha um destino diferente da origem.')
        if not preserve_captions and not hide_author:
            raise UserError('Para remover legendas, ative também Ocultar nomes dos autores.')
        ids = None
        if message_ids is None:
            if not valid_id(first_id) or not valid_id(last_id) or first_id > last_id:
                raise UserError('Informe um intervalo crescente de mensagens.')
        else:
            if first_id is not None or last_id is not None or not message_ids or not all(valid_id(i) for i in message_ids):
                raise UserError('Selecione mensagens válidas ou informe um intervalo.')
            ids = sorted(set(message_ids))
        route = (source_id,topic_id,destination_id,destination_topic)
        options = (bool(hide_author),bool(preserve_captions),bool(preserve_albums))
        fingerprint = hashlib.sha256(json.dumps([route,options,ids,first_id,last_id]).encode()).hexdigest()
        async with self.engine.lock:
            tg = await self.engine.connected()
            owner = str((await tg.get_me()).id)
            await ForwardTransport.open(tg, *route)
            with self.store.lock, self.db:
                if clone_history:
                    prior = self.db.execute('select id,clone_history from forward_jobs where owner=? and source_id=? and topic_id is ? and destination_id=? and destination_topic is ? order by id desc limit 1',(owner,*route)).fetchone()
                    if prior:
                        if prior['clone_history']:
                            return prior['id']
                        raise UserError('Já existe transferência entre estes espaços.')
                existing = self.db.execute("""
                    select id from forward_jobs where owner=? and fingerprint=?
                    order by id desc limit 1
                """, (owner,fingerprint)).fetchone()
                if existing:
                    return existing['id']
                job = self.db.execute("""
                    insert into forward_jobs(owner,fingerprint,source_id,topic_id,destination_id,destination_topic,
                        source_name,destination_name,first_id,last_id,cursor,hide_author,preserve_captions,
                        preserve_albums,discovered,total,created_at)
                    values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                """, (owner,fingerprint,*route,str(source_name)[:256],str(destination_name)[:256],first_id,
                      last_id,(first_id or 1)-1,*options,ids is not None,len(ids or ()),now())).lastrowid
                if clone_history:
                    self.db.execute('update forward_jobs set clone_history=1 where id=?',(job,))
                self._insert_items(job, ids or ())
        return job

    async def repeat(self, job_id, confirmed=False):
        owner = await self._identity()
        job = self._row(job_id,owner)
        if job.get('clone_history'):
            raise UserError('Uma clonagem não pode ser repetida integralmente. Confira o histórico para evitar duplicatas.')
        if not confirmed or job['status'] not in ('completed','partial','failed','cancelled'):
            raise UserError('Confirme a repetição de uma operação encerrada.')
        # Copy the original selection in SQLite, without loading a large job into memory.
        async with self.engine.lock:
            tg = await self.engine.connected()
            if str((await tg.get_me()).id) != owner:
                raise UserError('A conta conectada mudou.')
            await ForwardTransport.open(tg,job['source_id'],job['topic_id'],job['destination_id'],job['destination_topic'])
            with self.store.lock,self.db:
                existing = self.db.execute("""
                    select id from forward_jobs where owner=? and fingerprint=? and status in ('pending','running','paused')
                """, (owner,job['fingerprint'])).fetchone()
                if existing:
                    return existing[0]
                new = self.db.execute("""
                    insert into forward_jobs(owner,fingerprint,source_id,topic_id,destination_id,destination_topic,
                        source_name,destination_name,first_id,last_id,cursor,hide_author,preserve_captions,
                        preserve_albums,discovered,total,created_at)
                    select owner,fingerprint,source_id,topic_id,destination_id,destination_topic,source_name,
                        destination_name,first_id,last_id,coalesce(first_id,1)-1,hide_author,preserve_captions,
                        preserve_albums,(first_id is null),case when first_id is null then total else 0 end,?
                    from forward_jobs where id=?
                """, (now(),job_id)).lastrowid
                if job['first_id'] is None:
                    self.db.execute("""
                        insert into forward_job_items(job_id,source_message_id,random_id)
                        select ?,source_message_id,max(1,abs(random())) from forward_job_items where job_id=?
                    """, (new,job_id))
        return new

    async def _control(self, job, state, allowed):
        owner = await self._identity()
        row = self._row(job, owner)
        if row['status'] in allowed:
            with self.store.lock,self.db:
                self.db.execute('update forward_jobs set status=?,completed_at=?,error=null where id=?',
                                (state,now() if state=='cancelled' else None,job))

    async def pause(self, job_id):
        await self._control(job_id,'paused',('pending','running'))

    async def cancel(self, job_id):
        await self._control(job_id,'cancelled',('pending','running','paused'))

    async def resume(self, job_id):
        await self._control(job_id,'pending',('paused',))

    def _running(self, job):
        with self.store.lock:
            return not self.engine.stopping and self.db.execute('select status from forward_jobs where id=?',(job,)).fetchone()[0]=='running'

    def _delay(self, owner, seconds):
        with self.store.lock,self.db:
            self.db.execute("""insert into forward_limits values(?,?) on conflict(owner)
                               do update set until_time=max(until_time,excluded.until_time)""",(owner,time.time()+seconds))

    async def _ready(self, job, owner):
        while self._running(job):
            with self.store.lock:
                row = self.db.execute('select until_time from forward_limits where owner=?',(owner,)).fetchone()
            delay = row[0]-time.time() if row else 0
            if delay <= 0:
                return True
            await asyncio.sleep(min(0.3,delay))
        return False

    def _finish_items(self, job, rows):
        with self.store.lock,self.db:
            self.db.executemany("""update forward_job_items set status=?,destination_message_id=?,error=?,processed_at=?
                where job_id=? and source_message_id=?""",
                ((state,dest,error,now(),job,i) for i,state,dest,error in rows))
            sent = sum(state=='sent' for _,state,_,_ in rows)
            self.db.execute('update forward_jobs set processed=processed+?,success=success+?,errors=errors+? where id=?',
                            (len(rows),sent,len(rows)-sent,job))

    async def _discover(self, transport, row):
        job = row['id']
        ids, after = await transport.page(row['first_id'],row['last_id'],row['cursor'],PAGE)
        if not self._running(job):
            return
        with self.store.lock,self.db:
            self._insert_items(job,ids)
            self.db.execute('update forward_jobs set total=total+?,cursor=?,discovered=? where id=?',
                            (len(ids),after or row['last_id'],after is None,job))

    async def _send(self, transport, row, batch):
        job = row['id']
        ids = [item['source_message_id'] for item in batch]
        random_ids = [item['random_id'] for item in batch]
        with self.store.lock,self.db:
            self.db.executemany("""update forward_job_items set status='sending',attempts=attempts+1
                                   where job_id=? and source_message_id=?""", ((job,i) for i in ids))
        try:
            receipt = await transport.send(ids,random_ids,hide_author=bool(row['hide_author']),
                                           preserve_captions=bool(row['preserve_captions']))
        except WAIT_ERRORS as reason:
            self._delay(row['owner'],reason.seconds)
            if max(item['attempts'] for item in batch)+1 < MAX_ATTEMPTS:
                with self.store.lock,self.db:
                    self.db.executemany("update forward_job_items set status='pending' where job_id=? and source_message_id=?",
                                        ((job,i) for i in ids))
                return False
            failure = 'Limite de envio do Telegram após três tentativas.'
            self._finish_items(job,[(i,'failed',None,failure) for i in ids])
        except UserError as reason:
            self._finish_items(job,[(i,'failed',None,str(reason)) for i in ids])
        except (OSError,TimeoutError,errors.RPCError):
            self._finish_items(job,[(i,'uncertain',None,UNKNOWN) for i in ids])
        except BaseException:
            self._finish_items(job,[(i,'uncertain',None,UNKNOWN) for i in ids])
            raise
        else:
            self._finish_items(job,[(i,'sent',receipt[i],None) if i in receipt else
                                    (i,'uncertain',None,UNKNOWN) for i in ids])
        self._delay(row['owner'],SEND_INTERVAL)
        return True

    async def _batch(self, transport, row):
        job = row['id']
        with self.store.lock:
            pending = self.db.execute("""select source_message_id,random_id,attempts from forward_job_items
                where job_id=? and status='pending' order by source_message_id limit ?""",(job,PAGE)).fetchall()
        if not pending:
            with self.store.lock,self.db:
                self.db.execute("""update forward_jobs set status=case when errors=0 then 'completed'
                                    when success=0 then 'failed' else 'partial' end,completed_at=?
                                    where id=? and status='running'""",(now(),job))
            return
        albums = await transport.inspect([item['source_message_id'] for item in pending])
        def group(item):
            i = item['source_message_id']
            album = albums.get(i)
            return ('album',album) if row['preserve_albums'] and album else ('message',i)
        groups = [list(items) for _,items in groupby(pending,group)]
        # Leave the last album for the next page if it could span this boundary.
        if len(pending)==PAGE and len(groups)>1 and albums.get(pending[-1]['source_message_id']) and row['preserve_albums']:
            groups.pop()
        for batch in groups:
            if not await self._ready(job,row['owner']):
                return
            await self.engine.verify_license(row['owner'],force=False)
            if not self._running(job):
                return
            i = batch[0]['source_message_id']
            if i not in albums:
                self._finish_items(job,[(i,'failed',None,MISSING)])
            elif not await self._send(transport,row,batch):
                return

    async def run(self, job_id):
        owner = await self._identity()
        async with self.serial:
            row = self._row(job_id,owner)
            if row['status'] != 'pending':
                return
            with self.store.lock,self.db:
                self.db.execute("""update forward_jobs set status='running',started_at=coalesce(started_at,?)
                                   where id=?""",(now(),job_id))
            try:
                self.active_owner = owner
                async with self.engine.lock:
                    tg = await self.engine.connected()
                    if str((await tg.get_me()).id) != owner:
                        raise UserError('A conta conectada mudou.')
                    failures = 0
                    transport = None
                    while await self._ready(job_id,owner):
                        try:
                            await self.engine.verify_license(owner,force=False)
                            if transport is None:
                                transport = await ForwardTransport.open(tg,row['source_id'],row['topic_id'],
                                                                       row['destination_id'],row['destination_topic'])
                            row = self._row(job_id,owner)
                            if not self._running(job_id):
                                break
                            if row['discovered']:
                                await self._batch(transport,row)
                            else:
                                await self._discover(transport,row)
                            failures = 0
                        except WAIT_ERRORS as exc:
                            failures += 1
                            self._delay(owner,exc.seconds)
                            if failures >= MAX_ATTEMPTS:
                                raise UserError('O Telegram limitou a leitura. Retome a operação após a espera.') from None
                        except (TimeoutError,OSError,errors.ServerError):
                            failures += 1
                            if failures >= MAX_ATTEMPTS:
                                raise UserError('Falha temporária na leitura. Confira a conexão e retome.') from None
                            self._delay(owner,2**failures)
            except Exception as reason:
                with self.store.lock,self.db:
                    self.db.execute("update forward_jobs set status='paused',error=? where id=? and status='running'",
                                    (safe_error(reason),job_id))
            finally:
                self.active_owner = None
                with self.store.lock,self.db:
                    self.db.execute("update forward_jobs set status='paused' where id=? and status='running'",(job_id,))
