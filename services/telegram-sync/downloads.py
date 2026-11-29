"""Native Telegram connection, queue and download delivery for the Mousefy web panel."""
import asyncio
import json
import logging
import os
import secrets
import uuid
from contextlib import asynccontextmanager, suppress
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal

import psycopg
from cryptography.fernet import InvalidToken
from fastapi import APIRouter, Header, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field
from telethon import errors, types, utils

import channel_automation
from download_repository import Repository
from forwarding import forward, preview as forward_preview
from download_worker import RATE_LIMIT, PermanentDownloadError, archive_chunks, item_path, process_download

log = logging.getLogger('uvicorn.error')
Category = Literal['photo', 'video', 'gif', 'audio', 'music', 'voice', 'document', 'sticker', 'other']


class LinkRule(BaseModel):
    original: str = Field(min_length=1, max_length=2048)
    replacement: str = Field(min_length=1, max_length=2048)


class Command(BaseModel):
    action: Literal['overview', 'begin_login', 'verify_login', 'verify_password', 'disconnect',
                    'sources', 'create', 'pause', 'resume', 'retry', 'details', 'ticket',
                    'forward_preview', 'forward_send',
                    'automation_list', 'automation_create', 'automation_control']
    loginId: uuid.UUID | None = None
    connectionId: uuid.UUID | None = None
    jobId: uuid.UUID | None = None
    itemId: uuid.UUID | None = None
    phone: str = Field(default='', pattern=r'^\+[1-9]\d{7,14}$')
    code: str = Field(default='', pattern=r'^\d{4,8}$')
    password: str = Field(default='', max_length=256)
    sourceId: str = Field(default='', pattern=r'^-\d{1,19}$')
    destinationId: str = Field(default='', pattern=r'^-\d{1,19}$')
    requestId: uuid.UUID | None = None
    messageIds: list[int] = Field(default_factory=list, max_length=100)
    hideAuthor: bool = False
    confirmed: bool = False
    automationId: uuid.UUID | None = None
    control: Literal['pause', 'resume', 'stop'] | None = None
    linkRules: list[LinkRule] = Field(default_factory=list, max_length=10)
    cursor: int = Field(default=0, ge=0, le=2147483647)
    days: Literal[0, 7, 30, 90] = 0
    messageLimit: int | None = Field(default=None, ge=1, le=1000000)
    categories: list[Category] = Field(default_factory=list, max_length=9)


def dependencies():
    from app import cipher, client, db, owner
    return cipher, client, db, owner


def root():
    return Path(os.environ['TELEGRAM_DOWNLOAD_DIR']).resolve()


def quota(conn, user):
    return conn.execute("select private.mousefy_account_limit(%s,'telegram') as value", (user,)).fetchone()['value']


def available(conn, user):
    if quota(conn, user) == 0:
        raise HTTPException(403, 'Escolha um plano ativo para usar o Telegram Sync.')


def connection(conn, user, connection_id):
    row = conn.execute("""
        select c.* from private.telegram_native_connections c
        join private.mousefy_telegram_accounts a on a.user_id=c.user_id and a.telegram_id=c.telegram_id
        where c.id=%s and c.user_id=%s and c.session_ciphertext <> ''
    """, (connection_id, user)).fetchone()
    if not row:
        raise HTTPException(404, 'Conecte esta conta do Telegram novamente para continuar.')
    return row


async def resolve(tg, source_id, *, reject_protected=True):
    async for dialog in tg.iter_dialogs():
        if str(dialog.id) != source_id:
            continue
        entity = dialog.entity
        if not isinstance(entity, (types.Chat, types.Channel)):
            break
        if reject_protected and getattr(entity, 'noforwards', False):
            raise ValueError('Este grupo ou canal tem proteção de conteúdo.')
        return dialog.input_entity
    raise ValueError('O grupo ou canal não está disponível nesta conta.')


async def sources(tg, cursor):
    rows = []
    scanned = 0
    # Telethon's dialog offset is based on a Telegram peer, so this bounded UI
    # page scans forward to its offset without loading the full dialog list.
    async for dialog in tg.iter_dialogs(limit=cursor + 41):
        scanned += 1
        if scanned <= cursor:
            continue
        if scanned == cursor + 41:
            return {'sources': rows, 'nextCursor': cursor + 40}
        entity = dialog.entity
        if isinstance(entity, (types.Chat, types.Channel)):
            rows.append({
                'id': str(dialog.id), 'title': dialog.name or 'Sem nome',
                'username': getattr(entity, 'username', None),
                'kind': 'channel' if getattr(entity, 'broadcast', False) else 'group',
                'protected': bool(getattr(entity, 'noforwards', False)),
            })
    return {'sources': rows, 'nextCursor': None}


def bind_connection(conn, user, profile, session):
    conn.execute("select pg_advisory_xact_lock(hashtextextended('mousefy-telegram:' || %s,0))", (str(user),))
    limit = quota(conn, user)
    telegram_id = str(profile.id)
    already = conn.execute("""
        select 1 from private.mousefy_telegram_accounts where user_id=%s and telegram_id=%s
    """, (user, telegram_id)).fetchone()
    count = conn.execute("""
        select count(*) as count from private.mousefy_telegram_accounts where user_id=%s
    """, (user,)).fetchone()['count']
    if limit == 0 or (limit is not None and not already and count >= limit):
        raise HTTPException(409, 'Limite de contas atingido. Libere uma vaga em Licença Mousefy ou confira os planos.')
    conn.execute("""
        insert into private.mousefy_telegram_accounts (user_id,telegram_id) values (%s,%s) on conflict do nothing
    """, (user, telegram_id))
    conn.execute("""
        insert into private.telegram_native_connections(user_id,telegram_id,name,username,session_ciphertext)
        values (%s,%s,%s,%s,%s)
        on conflict (user_id,telegram_id) do update set name=excluded.name,username=excluded.username,
            session_ciphertext=excluded.session_ciphertext,connected_at=now()
    """, (user, telegram_id, utils.get_display_name(profile) or 'Minha conta', profile.username, session))
    conn.execute('delete from private.telegram_native_logins where user_id=%s', (user,))


async def login(user, cmd, repo):
    cipher, client, db, _ = dependencies()
    with repo.lock('login:' + user) as locked:
        if not locked:
            raise HTTPException(409, 'Já há uma tentativa de conexão em andamento.')
        with db() as conn:
            available(conn, user)
            conn.execute("delete from private.telegram_native_logins where expires_at <= now()")
            if cmd.action == 'begin_login':
                if not cmd.phone:
                    raise HTTPException(400, 'Informe o número completo com código do país.')
                recent = conn.execute("""
                    select 1 from private.telegram_native_logins where user_id=%s
                    and expires_at > now() + interval '9 minutes 30 seconds'
                """, (user,)).fetchone()
                if recent:
                    raise HTTPException(429, 'Aguarde 30 segundos antes de pedir outro código.')
                values = {}
            else:
                entry = conn.execute("""
                    update private.telegram_native_logins set attempts=attempts+1
                    where user_id=%s and id=%s and stage=%s and attempts<5 and expires_at>now()
                    returning encrypted
                """, (user, cmd.loginId, 'code' if cmd.action == 'verify_login' else 'password')).fetchone()
                if not entry:
                    raise HTTPException(409, 'Esta tentativa expirou ou atingiu o limite. Comece novamente.')
                values = json.loads(cipher().decrypt(entry['encrypted'].encode()))
        tg = client(values.get('session', ''))
        tg.flood_sleep_threshold = 0
        try:
            await tg.connect()
            if cmd.action == 'begin_login':
                sent = await tg.send_code_request(cmd.phone)
                encrypted = cipher().encrypt(json.dumps({
                    'phone': cmd.phone, 'hash': sent.phone_code_hash, 'session': tg.session.save(),
                }).encode()).decode()
                with db() as conn:
                    row = conn.execute("""
                        insert into private.telegram_native_logins(user_id,encrypted,stage)
                        values (%s,%s,'code') on conflict (user_id) do update
                        set id=excluded.id,encrypted=excluded.encrypted,stage='code',expires_at=excluded.expires_at,attempts=0
                        returning id
                    """, (user, encrypted)).fetchone()
                return {'login': 'code', 'loginId': row['id']}
            if cmd.action == 'verify_login':
                if not cmd.code:
                    raise HTTPException(400, 'Informe o código recebido no Telegram.')
                try:
                    await tg.sign_in(phone=values['phone'], code=cmd.code, phone_code_hash=values['hash'])
                except errors.SessionPasswordNeededError:
                    encrypted = cipher().encrypt(json.dumps({'session': tg.session.save()}).encode()).decode()
                    with db() as conn:
                        conn.execute("""
                            update private.telegram_native_logins set stage='password',encrypted=%s,attempts=0
                            where id=%s and user_id=%s
                        """, (encrypted, cmd.loginId, user))
                    return {'login': 'password', 'loginId': cmd.loginId}
            else:
                if not cmd.password:
                    raise HTTPException(400, 'Informe sua senha de duas etapas.')
                await tg.sign_in(password=cmd.password)
            profile = await tg.get_me()
            if not isinstance(profile, types.User) or profile.bot:
                raise HTTPException(400, 'Entre com uma conta pessoal do Telegram.')
            with db() as conn:
                bind_connection(conn, user, profile, cipher().encrypt(tg.session.save().encode()).decode())
            return {'login': 'connected'}
        finally:
            await tg.disconnect()


async def execute(user, cmd, repo):
    cipher, client, db, _ = dependencies()
    if cmd.action in ('begin_login', 'verify_login', 'verify_password'):
        return await login(user, cmd, repo)
    with db() as conn:
        available(conn, user)
        if cmd.action == 'overview':
            connected = conn.execute("""
                select c.id,c.name,c.username from private.telegram_native_connections c
                join private.mousefy_telegram_accounts a on a.user_id=c.user_id and a.telegram_id=c.telegram_id
                where c.user_id=%s and c.session_ciphertext <> '' order by c.connected_at desc
            """, (user,)).fetchall()
            return {'available': True, 'connections': connected, 'jobs': repo.jobs(user)}
        if cmd.action == 'automation_list':
            rows = conn.execute(f'''
                select {channel_automation.FIELDS} from private.telegram_channel_automations
                where user_id=%s and connection_id=%s order by created_at desc limit 50
            ''', (user, cmd.connectionId)).fetchall()
            return {'automations': rows}
        if cmd.action == 'automation_control':
            status, valid = {
                'pause': ('paused', ['active']),
                'resume': ('active', ['paused']),
                'stop': ('stopped', ['paused', 'active', 'attention']),
            }.get(cmd.control, ('stopped', []))
            if cmd.control == 'resume':
                connection(conn, user, cmd.connectionId)
            row = conn.execute(f'''
                update private.telegram_channel_automations set status=%s,error=null,next_run=now()
                where id=%s and user_id=%s and connection_id=%s and status=any(%s)
                returning {channel_automation.FIELDS}
            ''', (status, cmd.automationId, user, cmd.connectionId, valid)).fetchone()
            if not row:
                raise HTTPException(409, 'Atualize a página e confira o estado da automação.')
            return {'automation': row}
        if cmd.action == 'disconnect':
            conn.execute('''
                update private.telegram_channel_automations set status='paused',error='A conta foi desconectada.'
                where user_id=%s and connection_id=%s and status='active'
            ''', (user, cmd.connectionId))
            conn.execute("""
                update private.telegram_download_jobs set status='paused',error='A conta foi desconectada.'
                where user_id=%s and connection_id=%s and status in ('queued','running','paused')
            """, (user, cmd.connectionId))
            # Keep the connection ID so jobs can resume after reauthorization.
            conn.execute("""
                update private.telegram_native_connections set session_ciphertext=''
                where user_id=%s and id=%s
            """, (user, cmd.connectionId))
            return {}
        if cmd.action in ('details', 'ticket', 'pause', 'resume', 'retry'):
            job = repo.jobs(user, cmd.jobId) if cmd.jobId else None
            if not job:
                raise HTTPException(404, 'Operação não encontrada.')
            if cmd.action == 'details':
                items = conn.execute("""
                    select sequence,id,category,filename,status,bytes,error from private.telegram_download_items
                    where job_id=%s and sequence>%s order by sequence limit 51
                """, (cmd.jobId, cmd.cursor)).fetchall()
                return {'job': job, 'items': items[:50], 'nextCursor': items[49]['sequence'] if len(items)>50 else None}
            if cmd.action == 'ticket':
                if cmd.itemId:
                    item = conn.execute("""
                        select 1 from private.telegram_download_items where id=%s and job_id=%s and status='downloaded'
                    """, (cmd.itemId, cmd.jobId)).fetchone()
                    if not item:
                        raise HTTPException(404, 'Arquivo indisponível.')
                elif job['status'] != 'completed' or not job['downloaded']:
                    raise HTTPException(409, 'O arquivo ZIP ainda não está pronto.')
                return {'ticket': cipher().encrypt(json.dumps({
                    'purpose': 'telegram-download', 'user': user, 'job': str(cmd.jobId),
                    'item': str(cmd.itemId) if cmd.itemId else None,
                }).encode()).decode()}
            repo.control(user, cmd.jobId, cmd.action)
            return {'job': repo.jobs(user, cmd.jobId)}
        row = connection(conn, user, cmd.connectionId)
    tg = client(cipher().decrypt(row['session_ciphertext'].encode()).decode())
    tg.flood_sleep_threshold = 0
    with repo.lock('tg:' + str(row['id'])) as locked:
        if not locked:
            raise HTTPException(409, 'Esta conta está processando um download. Aguarde um momento.')
        try:
            await tg.connect()
            if not await tg.is_user_authorized():
                raise HTTPException(409, 'A sessão do Telegram expirou. Conecte a conta novamente.')
            if cmd.action == 'sources':
                return await sources(tg, cmd.cursor)
            if cmd.action == 'automation_create':
                return await channel_automation.create(tg, cmd, resolve, db, user)
            if cmd.action == 'forward_preview':
                if not cmd.sourceId:
                    raise HTTPException(400, 'Selecione o grupo ou canal de origem.')
                return await forward_preview(tg, cmd, resolve)
            if cmd.action == 'forward_send':
                if any(i <= 0 or i > 2147483647 for i in cmd.messageIds):
                    raise HTTPException(400, 'Seleção de mídias inválida.')
                return await forward(tg, cmd, resolve, db, user)
            if not cmd.categories or not cmd.sourceId:
                raise HTTPException(400, 'Escolha um grupo ou canal e os tipos de conteúdo.')
            peer = await resolve(tg, cmd.sourceId)
            source = await tg.get_entity(peer)
            if getattr(source, 'noforwards', False):
                raise ValueError('Este grupo ou canal tem proteção de conteúdo.')
            since = datetime.now(timezone.utc) - timedelta(days=cmd.days) if cmd.days else None
            with db() as conn:
                try:
                    row = conn.execute("""
                        insert into private.telegram_download_jobs(user_id,connection_id,source_id,source_title,categories,since,message_limit)
                        values (%s,%s,%s,%s,%s,%s,%s) returning id
                    """, (user, cmd.connectionId, cmd.sourceId, source.title, list(dict.fromkeys(cmd.categories)), since, cmd.messageLimit)).fetchone()
                except psycopg.errors.UniqueViolation:
                    raise HTTPException(409, 'Já existe uma operação ativa. Retome ou aguarde a conclusão.') from None
            log.info('telegram_download queued job=%s user=%s peer=%s', row['id'], user, cmd.sourceId)
            return {'job': repo.jobs(user, row['id'])}
        finally:
            await tg.disconnect()


async def tick(repo):
    cipher, client, db, _ = dependencies()
    with db() as conn:
        target = conn.execute("""
            select id,connection_id from private.telegram_download_jobs where status in ('queued','running')
            and next_run<=now() order by next_run limit 1
        """).fetchone()
    if not target:
        return
    with repo.lock('tg:' + str(target['connection_id'])) as locked:
        if not locked:
            return
        with db() as conn:
            job = conn.execute("""
                update private.telegram_download_jobs set status='running',updated_at=now()
                where id=%s and status in ('queued','running') and next_run<=now() returning *
            """, (target['id'],)).fetchone()
        if not job:
            return
        try:
            with db() as conn:
                available(conn, job['user_id'])
                row = connection(conn, job['user_id'], job['connection_id'])
            tg = client(cipher().decrypt(row['session_ciphertext'].encode()).decode())
            tg.flood_sleep_threshold = 0
            try:
                await tg.connect()
                if not await tg.is_user_authorized():
                    raise ValueError('A sessão do Telegram expirou. Conecte a conta novamente.')
                with db() as work_conn:
                    work_conn.autocommit = True
                    processing = Repository(db, resolve, work_conn)
                    finished = await process_download(job, tg, processing, root())
            finally:
                await tg.disconnect()
            if finished:
                with db() as conn:
                    conn.execute("""
                        update private.telegram_download_jobs set status='completed',finished_at=now(),
                            active_bytes=0,current_file=null,error=null where id=%s and status='running'
                    """, (job['id'],))
                summary = repo.jobs(job['user_id'], job['id'])
                duration = (datetime.now(timezone.utc) - job['created_at']).total_seconds()
                log.info('telegram_download job=%s seconds=%.0f scanned=%s downloaded=%s skipped=%s failed=%s',
                         job['id'], duration, summary['scanned'], summary['downloaded'], summary['skipped'], summary['failed'])
            else:
                with db() as conn:
                    conn.execute("""
                        update private.telegram_download_jobs set next_run=now(),failures=0,error=null
                        where id=%s and status='running'
                    """, (job['id'],))
        except RATE_LIMIT as exc:
            with db() as conn:
                conn.execute("""
                    update private.telegram_download_jobs set next_run=now()+make_interval(secs=>%s),
                        error='O Telegram pediu uma pausa. Vamos retomar automaticamente.',active_bytes=0,current_file=null
                    where id=%s and status='running'
                """, (max(1, exc.seconds), job['id']))
        except (PermanentDownloadError, ValueError, HTTPException, InvalidToken) as exc:
            message = exc.detail if isinstance(exc, HTTPException) else (
                str(exc) if isinstance(exc, (PermanentDownloadError, ValueError)) else 'Conecte a conta do Telegram novamente.')
            with db() as conn:
                conn.execute("""
                    update private.telegram_download_jobs set status='failed',error=%s,
                    active_bytes=0,current_file=null where id=%s and status='running'
                """, (message, job['id']))
        except Exception as exc:
            log.warning('telegram_download retry job=%s kind=%s', job['id'], type(exc).__name__)
            with db() as conn:
                conn.execute("""
                    update private.telegram_download_jobs set failures=failures+1,
                        active_bytes=0,current_file=null,
                        status=case when failures>=4 then 'failed' else 'queued' end,
                        next_run=now()+make_interval(secs=>5*(failures+1)),
                        error='O download foi interrompido. Verifique a conexão e tente retomar.'
                    where id=%s and status='running'
                """, (job['id'],))


enabled = bool(os.getenv('TELEGRAM_DOWNLOAD_DIR') and os.getenv('TELEGRAM_DOWNLOAD_GATEWAY_SECRET'))
router = APIRouter()


@asynccontextmanager
async def lifespan(_app):
    if not enabled:
        yield
        return
    _, _, db, _ = dependencies()
    root().mkdir(parents=True, exist_ok=True)
    async def serve():
        repo = Repository(db, resolve)
        while True:
            try:
                await tick(repo)
            except Exception as exc:
                log.warning('telegram_download worker unavailable kind=%s', type(exc).__name__)
            await asyncio.sleep(1)
    async def automate():
        repo = Repository(db, resolve)
        cipher, client, _, _ = dependencies()
        while True:
            try:
                await channel_automation.tick(db, repo, resolve, available, connection, client, cipher)
            except Exception as exc:
                log.warning('telegram automation worker unavailable kind=%s', type(exc).__name__)
            await asyncio.sleep(1)

    tasks = [asyncio.create_task(serve()), asyncio.create_task(automate())]
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        for task in tasks:
            with suppress(asyncio.CancelledError):
                await task


@router.post('/download-command')
async def command(cmd: Command, authorization: str | None = Header(default=None),
                  x_mousefy_gateway: str | None = Header(default=None)):
    if not enabled or not secrets.compare_digest(x_mousefy_gateway or '', os.environ['TELEGRAM_DOWNLOAD_GATEWAY_SECRET']):
        raise HTTPException(404, 'Serviço indisponível.')
    _, _, db, owner = dependencies()
    try:
        user = await owner(authorization)
        return await execute(user, cmd, Repository(db, resolve))
    except RATE_LIMIT:
        raise HTTPException(429, 'O Telegram pediu uma pausa. Aguarde e tente novamente.') from None
    except (errors.PhoneCodeInvalidError, errors.PhoneCodeExpiredError):
        raise HTTPException(400, 'O código está incorreto ou expirou.') from None
    except errors.PasswordHashInvalidError:
        raise HTTPException(400, 'A senha de duas etapas está incorreta.') from None
    except errors.PhoneNumberInvalidError:
        raise HTTPException(400, 'O Telegram não reconheceu este número.') from None
    except errors.RPCError:
        raise HTTPException(400, 'O Telegram recusou a operação. Confira a sessão e as permissões.') from None
    except InvalidToken:
        raise HTTPException(409, 'Conecte a conta do Telegram novamente.') from None
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from None
    except HTTPException:
        raise
    except Exception as exc:
        log.warning('telegram_download command failed action=%s kind=%s', cmd.action, type(exc).__name__)
        raise HTTPException(503, 'O serviço do Telegram está indisponível. Tente novamente.') from None


@router.get('/download-file/{ticket}')
def download_file(ticket: str):
    if not enabled or len(ticket) > 1024:
        raise HTTPException(404, 'Download indisponível.')
    cipher, _, db, _ = dependencies()
    try:
        grant = json.loads(cipher().decrypt(ticket.encode(), ttl=120))
        if grant.get('purpose') != 'telegram-download':
            raise ValueError()
        user, job_id = uuid.UUID(grant['user']), uuid.UUID(grant['job'])
        item_id = uuid.UUID(grant['item']) if grant['item'] else None
    except (ValueError, KeyError, TypeError, InvalidToken):
        raise HTTPException(404, 'O link expirou. Gere outro no Mousefy.') from None
    with db() as conn:
        available(conn, user)
        job = conn.execute('select * from private.telegram_download_jobs where id=%s and user_id=%s', (job_id,user)).fetchone()
        if not job:
            raise HTTPException(404, 'Download indisponível.')
        if item_id:
            item = conn.execute("""
                select category,filename from private.telegram_download_items
                where id=%s and job_id=%s and status='downloaded'
            """, (item_id, job_id)).fetchone()
            if not item:
                raise HTTPException(404, 'Arquivo indisponível.')
            path, filename = item_path(root(), job, item), item['filename']
        else:
            if job['status'] != 'completed':
                raise HTTPException(409, 'O arquivo ZIP ainda não está pronto.')
            items = conn.execute("""
                select category,filename from private.telegram_download_items
                where job_id=%s and status='downloaded' order by sequence
            """, (job_id,)).fetchall()
            if not items or any(not item_path(root(), job, item).is_file() for item in items):
                raise HTTPException(404, 'O arquivo não está disponível no armazenamento.')
            return StreamingResponse(
                archive_chunks(root(), job, items), media_type='application/zip',
                headers={'Content-Disposition': 'attachment; filename="Telegram-Sync.zip"',
                         'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
                         'X-Content-Type-Options': 'nosniff'},
            )
    if not path.is_file():
        raise HTTPException(404, 'O arquivo não está disponível no armazenamento.')
    return FileResponse(path, filename=filename, media_type='application/octet-stream',
                        headers={'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
                                 'X-Content-Type-Options': 'nosniff'})
