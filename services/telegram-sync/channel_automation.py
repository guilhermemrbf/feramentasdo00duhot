"""Persistent, opt-in Telegram channel mirroring."""
import asyncio
import copy
import hashlib
import logging
from datetime import datetime, timezone
from urllib.parse import urlsplit

import psycopg
from fastapi import HTTPException
from psycopg.types.json import Jsonb
from telethon import errors, types

from download_worker import RATE_LIMIT, protected
from forwarding import managed_peer

log = logging.getLogger('uvicorn.error')
FIELDS = 'id,connection_id,source_title,destination_title,rules,status,copied,edited,skipped,error'
MEDIA = (types.MessageMediaPhoto, types.MessageMediaDocument)


class SendUncertain(Exception):
    """A reservation may correspond to a message already delivered to Telegram."""


def valid_url(value):
    try:
        parts = urlsplit(value)
        return (parts.scheme == 'https' and bool(parts.hostname) and not parts.username
                and not parts.password and not any(c.isspace() for c in value))
    except ValueError:
        return False


def rules_dict(rules):
    result = {}
    for rule in rules:
        source, target = rule.original.strip(), rule.replacement.strip()
        if not valid_url(source) or not valid_url(target) or source in result:
            raise ValueError('Use links HTTPS completos e não repita o link original.')
        result[source] = target
    return result


def replace_links(text, entities, rules):
    # Telegram reports offsets in UTF-16 units, including astral emoji.
    raw = text.encode('utf-16-le')
    rewritten = copy.deepcopy(entities or [])
    for entity in sorted(rewritten, key=lambda e: e.offset, reverse=True):
        if isinstance(entity, types.MessageEntityTextUrl) and entity.url in rules:
            entity.url = rules[entity.url]
        if not isinstance(entity, types.MessageEntityUrl):
            continue
        start, end = entity.offset, entity.offset + entity.length
        replacement = rules.get(raw[start * 2:end * 2].decode('utf-16-le'))
        if replacement is None:
            continue
        encoded = replacement.encode('utf-16-le')
        raw = raw[:start * 2] + encoded + raw[end * 2:]
        size = len(encoded) // 2

        def relocate(position):
            if position <= start:
                return position
            if position >= end:
                return position + size - (end - start)
            return start + min(position - start, size)

        for item in rewritten:
            begin = relocate(item.offset)
            item.length = relocate(item.offset + item.length) - begin
            item.offset = begin
    return raw.decode('utf-16-le'), [entity for entity in rewritten if entity.length > 0]


def eligible(message):
    return (isinstance(message, types.Message) and not protected(message)
            and not getattr(message, 'reply_markup', None)
            and (not message.media or isinstance(message.media, (*MEDIA, types.MessageMediaWebPage))))


def content(message, rules):
    text, entities = replace_links(message.message or '', message.entities, rules)
    media = message.media if isinstance(message.media, MEDIA) else None
    if len(text.encode('utf-16-le')) // 2 > (1024 if media else 4096):
        raise ValueError('A publicação ultrapassou o limite do Telegram após a troca de links.')
    return text, entities, media


def version(message):
    media = getattr(message, 'photo', None) or getattr(message, 'document', None)
    digest = hashlib.sha256((message.message or '').encode())
    digest.update(str(getattr(media, 'id', None)).encode())
    for entity in message.entities or []:
        digest.update(bytes(entity))
    return digest.hexdigest()


async def create(tg, cmd, resolve, db, user):
    if not cmd.confirmed or not cmd.sourceId or not cmd.destinationId or cmd.sourceId == cmd.destinationId:
        raise ValueError('Escolha origem e destino diferentes e confirme a ativação.')
    rules = rules_dict(cmd.linkRules)
    source, source_chat = await managed_peer(tg, cmd.sourceId, resolve, origin=True)
    _, destination_chat = await managed_peer(tg, cmd.destinationId, resolve, origin=False)
    newest = await tg.get_messages(source, limit=1)
    checkpoint = newest[0].id if newest else 0
    with db() as conn:
        conn.execute("select pg_advisory_xact_lock(hashtextextended('telegram-automation-graph',0))")
        # Peer IDs identify shared channels across users. Check the complete graph
        # without returning data about other users' automations.
        cycle = conn.execute("""
            with recursive reachable(peer) as (
              select %s::text
              union
              select a.destination_id from private.telegram_channel_automations a
              join reachable r on a.source_id=r.peer where a.status <> 'stopped'
            ) select exists(select 1 from reachable where peer=%s) as blocked
        """, (cmd.destinationId, cmd.sourceId)).fetchone()['blocked']
        if cycle:
            raise ValueError('Esta configuração criaria um ciclo de publicações.')
        try:
            row = conn.execute(f"""
                insert into private.telegram_channel_automations
                (user_id,connection_id,source_id,destination_id,source_title,destination_title,rules,checkpoint)
                values (%s,%s,%s,%s,%s,%s,%s,%s) returning {FIELDS}
            """, (user, cmd.connectionId, cmd.sourceId, cmd.destinationId, source_chat.title,
                  destination_chat.title, Jsonb(rules), checkpoint)).fetchone()
        except psycopg.errors.UniqueViolation:
            raise ValueError('Já existe uma automação para essa origem e destino.') from None
    return {'automation': row}


def batches(messages):
    # Keep Telegram albums together, including albums at the end of a page.
    groups = []
    for message in messages:
        album = getattr(message, 'grouped_id', None)
        if album and groups and getattr(groups[-1][0], 'grouped_id', None) == album:
            groups[-1].append(message)
        else:
            groups.append([message])
    return groups


async def publish(tg, destination, batch, job, db):
    items = [content(message, job['rules']) for message in batch]
    if any(not text and not media for text, _, media in items):
        return False
    if len(batch) > 1 and not all(media is not None for _, _, media in items):
        return False
    ids = [message.id for message in batch]
    with db() as conn:
        reserved = conn.execute("""
            select source_id from private.telegram_channel_automation_posts
            where automation_id=%s and source_id=any(%s)
        """, (job['id'], ids)).fetchall()
        if reserved:
            raise SendUncertain()
        with conn.cursor() as cursor:
            cursor.executemany("""
                insert into private.telegram_channel_automation_posts(automation_id,source_id,source_version)
                values (%s,%s,%s)
            """, [(job['id'], message.id, version(message)) for message in batch])
    try:
        text, entities, media = items[0]
        if len(batch) > 1:
            sent = await tg.send_file(destination, [item[2] for item in items],
                                      caption=[item[0] for item in items],
                                      formatting_entities=[item[1] for item in items], parse_mode=None)
        elif media:
            sent = [await tg.send_file(destination, media, caption=text, formatting_entities=entities, parse_mode=None)]
        else:
            sent = [await tg.send_message(destination, text, formatting_entities=entities, parse_mode=None,
                                          link_preview=isinstance(batch[0].media, types.MessageMediaWebPage))]
        if len(sent) != len(batch) or any(not item or not item.id for item in sent):
            raise SendUncertain()
    except RATE_LIMIT:
        with db() as conn:
            conn.execute("""
                delete from private.telegram_channel_automation_posts
                where automation_id=%s and source_id=any(%s) and destination_id is null
            """, (job['id'], ids))
        raise
    except Exception as exc:
        raise SendUncertain() from exc

    with db() as conn:
        with conn.cursor() as cursor:
            cursor.executemany("""
                update private.telegram_channel_automation_posts set destination_id=%s
                where automation_id=%s and source_id=%s
            """, [(result.id, job['id'], message.id) for message, result in zip(batch, sent)])
        conn.execute("""
            update private.telegram_channel_automations
            set checkpoint=%s,copied=copied+%s where id=%s
        """, (ids[-1], len(ids), job['id']))
    return True


def active(db, job):
    with db() as conn:
        return conn.execute("""
            select 1 from private.telegram_channel_automations where id=%s and status='active'
        """, (job['id'],)).fetchone() is not None


async def review_edits(tg, source, destination, job, db):
    with db() as conn:
        tracked = conn.execute("""
            select distinct on (source_id) * from (
                (select source_id,destination_id,source_version from private.telegram_channel_automation_posts
                 where automation_id=%s and destination_id is not null order by checked_at,source_id limit 40)
                union all
                (select source_id,destination_id,source_version from private.telegram_channel_automation_posts
                 where automation_id=%s and destination_id is not null order by source_id desc limit 10)
            ) as candidates order by source_id
        """, (job['id'], job['id'])).fetchall()
    if not tracked:
        return
    messages = await tg.get_messages(source, ids=[row['source_id'] for row in tracked])
    by_id = {message.id: message for message in messages if message}
    for mapping in tracked:
        message = by_id.get(mapping['source_id'])
        current = mapping['source_version']
        if message and eligible(message) and version(message) != current:
            if not active(db, job):
                return
            text, entities, media = content(message, job['rules'])
            if text or media:
                try:
                    # Edits have an existing destination ID, so repeating one
                    # after a crash cannot create a duplicate publication.
                    await tg.edit_message(destination, mapping['destination_id'], text=text,
                                          file=media, formatting_entities=entities, parse_mode=None,
                                          link_preview=isinstance(message.media, types.MessageMediaWebPage))
                except errors.MessageNotModifiedError:
                    pass
                current = version(message)
                with db() as conn:
                    conn.execute("""
                        update private.telegram_channel_automations set edited=edited+1 where id=%s
                    """, (job['id'],))
        with db() as conn:
            conn.execute("""
                update private.telegram_channel_automation_posts set source_version=%s,checked_at=now()
                where automation_id=%s and source_id=%s
            """, (current, job['id'], mapping['source_id']))


async def run_automation(tg, job, db, resolve):
    source, _ = await managed_peer(tg, job['source_id'], resolve, origin=True)
    destination, _ = await managed_peer(tg, job['destination_id'], resolve, origin=False)
    records = [message async for message in tg.iter_messages(
        source, min_id=job['checkpoint'], reverse=True, limit=40)]
    if records and getattr(records[-1], 'grouped_id', None):
        album = records[-1].grouped_id
        async for message in tg.iter_messages(source, min_id=records[-1].id, reverse=True, limit=10):
            if getattr(message, 'grouped_id', None) != album:
                break
            records.append(message)
    for batch in batches(records):
        if not active(db, job):
            return
        if getattr(batch[-1], 'grouped_id', None) and (datetime.now(timezone.utc) - batch[-1].date).total_seconds() < 5:
            break
        if all(eligible(message) for message in batch) and await publish(tg, destination, batch, job, db):
            continue
        with db() as conn:
            conn.execute("""
                update private.telegram_channel_automations set checkpoint=%s,skipped=skipped+%s where id=%s
            """, (batch[-1].id, len(batch), job['id']))
    if active(db, job):
        await review_edits(tg, source, destination, job, db)


async def tick(db, repo, resolve, available, connection, client, cipher):
    with db() as conn:
        target = conn.execute("""
            select id,connection_id from private.telegram_channel_automations where status='active'
            and next_run<=now() order by next_run limit 1
        """).fetchone()
    if not target:
        return
    with repo.lock('tg:' + str(target['connection_id'])) as locked:
        if not locked:
            with db() as conn:
                conn.execute("""
                    update private.telegram_channel_automations set next_run=now()+interval '3 seconds'
                    where id=%s and status='active' and next_run<=now()
                """, (target['id'],))
            return
        with db() as conn:
            job = conn.execute("""
                update private.telegram_channel_automations set next_run=now()+interval '15 seconds'
                where id=%s and status='active' and next_run<=now() returning *
            """, (target['id'],)).fetchone()
        if not job:
            return
        try:
            with db() as conn:
                available(conn, job['user_id'])
                credentials = connection(conn, job['user_id'], job['connection_id'])
            tg = client(cipher().decrypt(credentials['session_ciphertext'].encode()).decode())
            tg.flood_sleep_threshold = 0
            try:
                async with asyncio.timeout(60):
                    await tg.connect()
                    if not await tg.is_user_authorized():
                        raise ValueError('Conecte sua conta do Telegram novamente.')
                    await run_automation(tg, job, db, resolve)
            finally:
                await tg.disconnect()
            with db() as conn:
                conn.execute("update private.telegram_channel_automations set error=null where id=%s and status='active'", (job['id'],))
        except RATE_LIMIT as exc:
            with db() as conn:
                conn.execute("""
                    update private.telegram_channel_automations set next_run=now()+make_interval(secs=>%s),
                      error='Aguardando o Telegram liberar a próxima consulta.'
                    where id=%s and status='active'
                """, (max(exc.seconds, 15), job['id']))
        except (TimeoutError, OSError):
            with db() as conn:
                conn.execute('''
                    update private.telegram_channel_automations set next_run=now()+interval '30 seconds',
                      error='Conexão temporariamente indisponível. A automação vai tentar novamente.'
                    where id=%s and status='active'
                ''', (job['id'],))
        except Exception as exc:
            if isinstance(exc, SendUncertain):
                message = 'Envio sem confirmação. Confira o destino antes de encerrar e configurar outra automação.'
            elif isinstance(exc, HTTPException):
                message = exc.detail
            elif isinstance(exc, ValueError):
                message = str(exc)
            else:
                message = 'A automação precisa de atenção. Confira a conexão e as permissões dos canais.'
            log.warning('telegram_automation stopped id=%s kind=%s', job['id'], type(exc).__name__)
            with db() as conn:
                conn.execute("""
                    update private.telegram_channel_automations set status='attention',error=%s
                    where id=%s and status='active'
                """, (message, job['id']))
