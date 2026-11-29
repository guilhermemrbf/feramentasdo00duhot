"""Explicit, bounded forwarding between Telegram spaces the user manages."""
import secrets

from fastapi import HTTPException
from psycopg.types.json import Jsonb
from telethon import errors, functions, types

from download_worker import RATE_LIMIT, candidate, protected


async def managed_peer(tg, source_id, resolve, *, origin):
    peer = await resolve(tg, source_id, reject_protected=origin)
    entity = await tg.get_entity(peer)
    if origin and getattr(entity, 'noforwards', False):
        raise HTTPException(400, 'A origem tem proteção de conteúdo.')
    permissions = await tg.get_permissions(entity, 'me')
    if not (permissions and (permissions.is_creator or permissions.is_admin)):
        raise HTTPException(403, 'A conta precisa administrar a origem e o destino.')
    if not origin and isinstance(entity, types.Channel) and entity.broadcast:
        if not (permissions.is_creator or getattr(permissions, 'post_messages', False)):
            raise HTTPException(403, 'A conta não tem permissão para publicar no destino.')
    return peer, entity


def media(message):
    if not isinstance(message, types.Message) or protected(message):
        return None
    return candidate(message)


async def preview(tg, cmd, resolve):
    source, _ = await managed_peer(tg, cmd.sourceId, resolve, origin=True)
    entries = []
    last_id = None
    scanned = 0
    async for message in tg.iter_messages(source, offset_id=cmd.cursor, limit=100):
        last_id = message.id
        scanned += 1
        item = media(message)
        if item:
            entries.append({
                'id': message.id, 'category': item['category'], 'filename': item['filename'],
                'date': message.date.isoformat(), 'caption': (message.message or '')[:200],
            })
    return {'messages': entries, 'nextCursor': last_id if scanned == 100 else None}


def prior_result(row, payload):
    if row['payload'] != payload:
        raise HTTPException(409, 'Esta confirmação pertence a outra seleção.')
    if row['status'] == 'sent':
        return {'forwardStatus': 'sent', 'count': len(payload['ids'])}
    if row['status'] == 'rejected':
        return {'forwardStatus': 'rejected'}
    return {'forwardStatus': 'uncertain'}


async def forward(tg, cmd, resolve, db, user):
    if (not cmd.confirmed or not cmd.requestId or not cmd.sourceId or not cmd.destinationId
            or cmd.sourceId == cmd.destinationId or not cmd.messageIds):
        raise HTTPException(400, 'Revise a seleção e escolha um destino diferente da origem.')
    ids = sorted(set(cmd.messageIds))
    payload = {
        'connection': str(cmd.connectionId), 'source': cmd.sourceId,
        'destination': cmd.destinationId, 'ids': ids, 'hideAuthor': cmd.hideAuthor,
    }
    with db() as conn:
        prior = conn.execute("""
            select payload,status from private.telegram_native_forwards where user_id=%s and request_id=%s
        """, (user, cmd.requestId)).fetchone()
    if prior:
        return prior_result(prior, payload)

    source, _ = await managed_peer(tg, cmd.sourceId, resolve, origin=True)
    destination, _ = await managed_peer(tg, cmd.destinationId, resolve, origin=False)
    messages = await tg.get_messages(source, ids=ids)
    if len(messages) != len(ids) or any(not media(message) for message in messages):
        raise HTTPException(409, 'Uma mídia selecionada foi removida ou está protegida. Revise a seleção.')

    # Record the reservation before calling Telegram. Never automatically resend
    # a batch if the result was lost after Telegram may have accepted it.
    with db() as conn:
        reservation = conn.execute("""
            insert into private.telegram_native_forwards(user_id,request_id,payload,status)
            values (%s,%s,%s,'sending') on conflict do nothing returning request_id
        """, (user, cmd.requestId, Jsonb(payload))).fetchone()
        if not reservation:
            prior = conn.execute("""
                select payload,status from private.telegram_native_forwards where user_id=%s and request_id=%s
            """, (user, cmd.requestId)).fetchone()
            return prior_result(prior, payload)

    status = 'uncertain'
    try:
        random_ids = []
        while len(random_ids) < len(ids):
            random_id = secrets.randbits(63)
            if random_id and random_id not in random_ids:
                random_ids.append(random_id)
        result = await tg(functions.messages.ForwardMessagesRequest(
            from_peer=source, to_peer=destination, id=ids, random_id=random_ids,
            drop_author=cmd.hideAuthor,
        ))
        acknowledged = {update.random_id for update in getattr(result, 'updates', [])
                        if isinstance(update, types.UpdateMessageID)}
        if set(random_ids) <= acknowledged:
            status = 'sent'
    except RATE_LIMIT:
        status = 'rejected'
    except errors.RPCError as exc:
        if 400 <= exc.code < 500:
            status = 'rejected'
    except (TimeoutError, OSError):
        pass
    finally:
        with db() as conn:
            conn.execute("""
                update private.telegram_native_forwards set status=%s where user_id=%s and request_id=%s
            """, (status, user, cmd.requestId))
    return prior_result({'status': status, 'payload': payload}, payload)
