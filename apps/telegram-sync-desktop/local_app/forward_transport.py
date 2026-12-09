"""Native forwarding over the desktop account's existing Telegram connection."""

from contextlib import contextmanager
from dataclasses import dataclass

from telethon import errors, functions, types, utils

from .domain import UserError
from .explorer import message_in_topic, resolve_topic
from .media_operations import (
    MAX_FORWARD, PROTECTED_ERRORS, WAIT_ERRORS as MEDIA_WAIT_ERRORS, can_forward,
    managed_entity, validate_source,
)

WAIT_ERRORS = (*MEDIA_WAIT_ERRORS, errors.SlowModeWaitError, errors.FloodTestPhoneWaitError)
MAX_MESSAGE_ID = 2**31 - 1


@contextmanager
def telegram_errors():
    try:
        yield
    except (*WAIT_ERRORS, errors.RandomIdDuplicateError):
        # The worker persists waits and distinguishes uncertain sends from refusals.
        raise
    except PROTECTED_ERRORS:
        raise UserError('O Telegram bloqueou o encaminhamento. Confira a proteção e o acesso ao chat.') from None
    except errors.RPCError as exc:
        if 400 <= exc.code < 500:
            raise UserError('O Telegram recusou a operação. Confira a mensagem, o tópico e as permissões.') from None
        raise


def valid_ids(ids):
    return (1 <= len(ids) <= MAX_FORWARD and
            all(type(item) is int and 1 <= item <= MAX_MESSAGE_ID for item in ids) and
            len(ids) == len(set(ids)))


@dataclass
class ForwardTransport:
    tg: object
    source: object
    destination: object
    source_id: int
    source_topic: int | None
    destination_topic: int | None

    @classmethod
    async def open(cls, tg, source_id, source_topic, destination_id, destination_topic):
        validate_source(source_id, source_topic)
        validate_source(destination_id, destination_topic)
        if source_id == destination_id:
            raise UserError('O destino precisa ser diferente da origem.')
        with telegram_errors():
            source = await managed_entity(tg, source_id, origin=True)
            destination = await managed_entity(tg, destination_id, origin=False)
            if bool(getattr(destination, 'forum', False)) != (destination_topic is not None):
                raise UserError('Escolha um tópico válido para o destino.')
            if source_topic is not None:
                await resolve_topic(tg, source, source_topic)
            if destination_topic is not None:
                await resolve_topic(tg, destination, destination_topic, writable=True)
            return cls(tg, await tg.get_input_entity(source), await tg.get_input_entity(destination),
                       source_id, source_topic, destination_topic)

    async def latest_id(self):
        """Freeze the historical boundary before creating the durable job."""
        options = dict(limit=1)
        if self.source_topic not in (None, 1):
            options['reply_to'] = self.source_topic
        with telegram_errors():
            rows = await self.tg.get_messages(self.source, **options)
        return rows[0].id if rows else None

    async def page(self, first_id, last_id, after_id, limit=100):
        """Read a bounded ascending page. The cursor follows *scanned* rows."""
        if not (1 <= first_id <= last_id <= MAX_MESSAGE_ID and
                first_id - 1 <= after_id <= last_id and 1 <= limit <= 100):
            raise UserError('Escolha um intervalo de mensagens válido.')
        if after_id == last_id:
            return [], None
        options = dict(min_id=after_id, max_id=last_id + 1, reverse=True, limit=limit)
        if self.source_topic not in (None, 1):
            options['reply_to'] = self.source_topic
        rows, scanned, cursor = [], 0, after_id
        with telegram_errors():
            async for message in self.tg.iter_messages(self.source, **options):
                scanned += 1
                cursor = message.id
                if message_in_topic(message, self.source_topic):
                    rows.append(cursor)
        return rows, cursor if scanned == limit and cursor < last_id else None

    async def inspect(self, ids):
        """Return eligible IDs and native album identifiers without copying any media."""
        if not valid_ids(ids):
            raise UserError('A seleção de mensagens para verificação é inválida.')
        with telegram_errors():
            messages = await self.tg.get_messages(self.source, ids=list(ids))
        requested = set(ids)
        return {
            message.id: message.grouped_id for message in messages
            if can_forward(message) and message.id in requested
            and utils.get_peer_id(message.peer_id) == self.source_id
            and message_in_topic(message, self.source_topic)
        }

    async def send(self, ids, random_ids, *, hide_author, preserve_captions):
        """Send one ordered selection with its previously persisted idempotency keys."""
        if (not valid_ids(ids) or list(ids) != sorted(ids) or len(random_ids) != len(ids)
                or any(type(key) is not int or not 0 < key < 2**63 for key in random_ids)
                or len(set(random_ids)) != len(ids)):
            raise UserError('O lote de encaminhamento é inválido.')
        if not preserve_captions and not hide_author:
            raise UserError('Para remover legendas, ative também a opção de ocultar os autores.')
        with telegram_errors():
            result = await self.tg(functions.messages.ForwardMessagesRequest(
                from_peer=self.source, to_peer=self.destination,
                id=list(ids), random_id=list(random_ids), drop_author=hide_author,
                drop_media_captions=not preserve_captions,
                top_msg_id=self.destination_topic if self.destination_topic != 1 else None,
            ))
        source_by_random = dict(zip(random_ids, ids))
        updates = (result.update,) if isinstance(result, types.UpdateShort) else getattr(result, 'updates', ())
        if len(ids) == 1 and isinstance(result, types.UpdateShortSentMessage) and result.id > 0:
            return {ids[0]: result.id}
        return {
            source_by_random[update.random_id]: update.id for update in updates
            if isinstance(update, types.UpdateMessageID) and update.random_id in source_by_random and update.id > 0
        }
