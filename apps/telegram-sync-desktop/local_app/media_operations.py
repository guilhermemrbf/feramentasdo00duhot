"""Licensed, local downloads and explicit native forwards for Telegram."""

import hashlib
import json
import mimetypes
import os
import re
import secrets
import tempfile
import threading
from dataclasses import dataclass
from pathlib import Path

from telethon import errors, functions, types

from .domain import UserError
from .explorer import is_protected, iter_messages, managed_destination, message_in_topic, resolve_source, resolve_topic

FOLDERS = {
    'photo': 'Fotos', 'video': 'Vídeos', 'gif': 'Animações',
    'voice': 'Mensagens de voz', 'audio': 'Áudios', 'sticker': 'Figurinhas',
    'document': 'Documentos',
}
PROTECTED_ERRORS = (errors.ChatForwardsRestrictedError, errors.ChannelPrivateError)
WAIT_ERRORS = (errors.FloodWaitError, errors.FloodPremiumWaitError)
MAX_FORWARD = 100


@dataclass(frozen=True)
class MediaFile:
    category: str
    key: str
    extension: str
    size: int | None


@dataclass(frozen=True)
class PreviewItem:
    id: int
    date: str
    kind: str
    text: str


class DownloadPaused(Exception):
    pass


def media_file(message):
    if not isinstance(message, types.Message) or is_protected(message):
        return None
    media = message.media
    if isinstance(media, types.MessageMediaPhoto) and isinstance(media.photo, types.Photo):
        return MediaFile('photo', f'photo-{media.photo.id}', '.jpg', None)
    if not isinstance(media, types.MessageMediaDocument) or not isinstance(media.document, types.Document):
        return None
    document = media.document
    attributes, mime = document.attributes, document.mime_type.lower()
    if any(isinstance(item, (types.DocumentAttributeSticker, types.DocumentAttributeCustomEmoji)) for item in attributes):
        category = 'sticker'
    elif mime == 'image/gif' or any(isinstance(item, types.DocumentAttributeAnimated) for item in attributes):
        category = 'gif'
    elif any(isinstance(item, types.DocumentAttributeAudio) and item.voice for item in attributes):
        category = 'voice'
    elif mime.startswith('audio/'):
        category = 'audio'
    elif mime.startswith('video/') or any(isinstance(item, types.DocumentAttributeVideo) for item in attributes):
        category = 'video'
    else:
        category = 'document'
    extension = mimetypes.guess_extension(mime) or '.bin'
    return MediaFile(category, f'doc-{document.id}', extension, document.size)


def can_forward(message):
    if not isinstance(message, types.Message) or is_protected(message):
        return False
    if message.media is None or isinstance(message.media, (types.MessageMediaEmpty, types.MessageMediaWebPage)):
        return bool(message.message)
    return media_file(message) is not None


def safe_path(directory, item):
    extension = item.extension if re.fullmatch(r'\.[A-Za-z0-9]{1,12}', item.extension) else '.bin'
    return directory / (item.key + extension)


async def managed_entity(tg, peer_id, *, origin):
    entity = await resolve_source(tg, peer_id, allow_protected=not origin)
    if origin:
        return entity
    permissions = await tg.get_permissions(entity, 'me')
    if permissions and (permissions.is_creator or (
        getattr(permissions, 'post_messages', False) if getattr(entity, 'broadcast', False)
        else not getattr(permissions, 'has_left', False) and getattr(permissions, 'send_messages', True)
        and (permissions.is_admin or managed_destination(entity))
        and not any(getattr(getattr(getattr(permissions, 'participant', None), 'banned_rights', None), name, False)
                    for name in ('view_messages', 'send_messages'))
    )):
        return entity
    raise UserError('A conta não tem permissão para publicar neste destino.')


def validate_source(source_id, topic_id):
    if type(source_id) is not int or source_id >= 0 or (
        topic_id is not None and (type(topic_id) is not int or topic_id < 1)
    ):
        raise UserError('Selecione um grupo ou canal e um tópico válidos.')


def different_destination(source_id, source_topic, destination_id, destination_topic):
    return source_id != destination_id or (
        source_topic is not None and destination_topic is not None and source_topic != destination_topic
    )


class MediaOperations:
    def __init__(self, engine):
        self.engine = engine
        self.cancel = threading.Event()
        self.store = engine.store
        with self.store.lock, self.store.conn:
            self.store.conn.execute("""
                create table if not exists media_forward_receipts (
                    fingerprint text primary key,
                    status text not null check(status in ('sending','sent','rejected','uncertain'))
                )
            """)

    async def preview(self, source_id, topic_id=None, offset_id=0):
        validate_source(source_id, topic_id)
        async with self.engine.lock:
            tg = await self.engine.connected()
            origin = await managed_entity(tg, source_id, origin=True)
            options = {'offset_id': offset_id, 'limit': 100}
            if topic_id is not None:
                await resolve_topic(tg, origin, topic_id)
                if topic_id != 1:
                    options['reply_to'] = topic_id
            rows, last_id, scanned = [], None, 0
            async for message in tg.iter_messages(origin, **options):
                last_id = message.id
                scanned += 1
                if can_forward(message) and message_in_topic(message, topic_id):
                    attachment = media_file(message)
                    rows.append(PreviewItem(
                        message.id, message.date.astimezone().strftime('%d/%m/%Y %H:%M'),
                        FOLDERS[attachment.category] if attachment else 'Texto',
                        ' '.join((message.message or '').split())[:160],
                    ))
            return rows, last_id if scanned == 100 else None

    def stopped(self):
        return self.cancel.is_set() or self.engine.stopping

    async def download(self, source_id, topic_id, directory, categories, limit):
        validate_source(source_id, topic_id)
        if not categories or set(categories) - FOLDERS.keys() or type(limit) is not int or not 1 <= limit <= 5000:
            raise UserError('Escolha os tipos de mídia e um limite entre 1 e 5.000 mensagens.')
        try:
            root = Path(directory).resolve(strict=True)
        except OSError:
            raise UserError('A pasta selecionada não está disponível. Escolha outra pasta.') from None
        if not root.is_dir():
            raise UserError('Escolha uma pasta para salvar os arquivos.')
        self.cancel.clear()
        saved = existing = scanned = 0
        seen = set()
        async with self.engine.lock:
            tg = await self.engine.connected()
            me = await tg.get_me()
            scope = root / f'Telegram-{me.id}' / f'chat-{source_id}' / (f'topico-{topic_id}' if topic_id else 'geral')
            async for message in iter_messages(tg, source_id, topic_id, limit=limit):
                if self.stopped():
                    break
                await self.engine.verify_license(str(me.id), force=False)
                scanned += 1
                item = media_file(message)
                if not item or item.category not in categories or item.key in seen:
                    continue
                seen.add(item.key)
                category = scope / FOLDERS[item.category]
                if category.resolve() != category:
                    raise UserError('A pasta contém um atalho. Escolha uma pasta local sem redirecionamentos.')
                category.mkdir(parents=True, exist_ok=True)
                destination = safe_path(category, item)
                if category.resolve() != category or destination.is_symlink():
                    raise UserError('A pasta contém um atalho. Escolha uma pasta local sem redirecionamentos.')
                if destination.exists():
                    if destination.is_file() and destination.stat().st_size > 0 and (
                        item.size is None or item.size == destination.stat().st_size
                    ):
                        existing += 1
                        continue
                    raise UserError('Um arquivo incompleto ocupa o nome final na pasta. Mova esse arquivo e retome.')
                try:
                    await self._save(tg, message, item, destination, saved + 1)
                except DownloadPaused:
                    break
                saved += 1
            return saved, existing, scanned, self.stopped()

    async def _save(self, tg, message, item, destination, ordinal):
        def progress(done, total):
            if self.stopped():
                raise DownloadPaused()
            if total:
                percent = min(100, done * 100 // total)
                if percent // 5 != progress.last:
                    progress.last = percent // 5
                    self.engine.emit('download_progress', f'Arquivo {ordinal} · {percent}%')

        progress.last = -1
        temp = tempfile.NamedTemporaryFile(dir=destination.parent, prefix='telegram-', suffix='.part', delete=False)
        temporary = Path(temp.name)
        try:
            with temp:
                await tg.download_media(message, file=temp, progress_callback=progress)
            if self.stopped():
                raise DownloadPaused()
            size = temporary.stat().st_size
            if not size or item.size is not None and size != item.size:
                raise UserError('O Telegram não entregou o arquivo inteiro. Retome o download para tentar novamente.')
            if os.name == 'nt':
                temporary.rename(destination)
            else:
                os.link(temporary, destination)
        finally:
            temporary.unlink(missing_ok=True)

    def reserve(self, fingerprint):
        with self.store.lock, self.store.conn:
            row = self.store.conn.execute(
                'select status from media_forward_receipts where fingerprint=?', (fingerprint,),
            ).fetchone()
            if row and row['status'] != 'rejected':
                return 'sent' if row['status'] == 'sent' else 'uncertain'
            self.store.conn.execute("""
                insert into media_forward_receipts values (?, 'sending')
                on conflict (fingerprint) do update set status='sending'
            """, (fingerprint,))
        return None

    async def forward(self, source_id, topic_id, destination_id, destination_topic, message_ids, *, hide_author=False, confirmed=False):
        validate_source(source_id, topic_id)
        validate_source(destination_id, destination_topic)
        if (not confirmed or not different_destination(source_id, topic_id, destination_id, destination_topic) or
                not 1 <= len(message_ids) <= MAX_FORWARD or
                any(type(item) is not int or item < 1 for item in message_ids) or
                len(set(message_ids)) != len(message_ids)):
            raise UserError('Confirme de 1 a 100 mensagens e escolha um destino diferente da origem.')
        async with self.engine.lock:
            tg = await self.engine.connected()
            origin = await managed_entity(tg, source_id, origin=True)
            destination = await managed_entity(tg, destination_id, origin=False)
            if bool(getattr(destination, 'forum', False)) != (destination_topic is not None):
                raise UserError('Escolha o tópico de destino deste fórum antes de continuar.')
            if topic_id is not None:
                await resolve_topic(tg, origin, topic_id)
            if destination_topic is not None:
                await resolve_topic(tg, destination, destination_topic, writable=True)
            from_peer = await tg.get_input_entity(origin)
            to_peer = await tg.get_input_entity(destination)
            ids = sorted(message_ids)
            messages = await tg.get_messages(from_peer, ids=ids)
            if (len(messages) != len(ids) or any(
                not can_forward(message) or message.id != expected or not message_in_topic(message, topic_id)
                for expected, message in zip(ids, messages)
            )):
                raise UserError('Uma mensagem selecionada mudou, foi removida ou está protegida. Atualize a prévia.')
            me = await tg.get_me()
            await self.engine.verify_license(str(me.id))
            fingerprint = hashlib.sha256(json.dumps([
                me.id, source_id, topic_id, destination_id, destination_topic, ids, hide_author,
            ], separators=(',', ':')).encode()).hexdigest()
            previous = self.reserve(fingerprint)
            if previous:
                return previous
            status = 'uncertain'
            try:
                random_ids = []
                while len(random_ids) < len(ids):
                    random_id = secrets.randbits(63)
                    if random_id and random_id not in random_ids:
                        random_ids.append(random_id)
                result = await tg(functions.messages.ForwardMessagesRequest(
                    from_peer=from_peer, to_peer=to_peer, id=ids, random_id=random_ids,
                    drop_author=hide_author, top_msg_id=destination_topic if destination_topic != 1 else None,
                ))
                acknowledged = {
                    update.random_id for update in getattr(result, 'updates', ())
                    if isinstance(update, types.UpdateMessageID)
                }
                if set(random_ids) <= acknowledged:
                    status = 'sent'
            except WAIT_ERRORS as exc:
                status = 'rejected'
                raise UserError(f'O Telegram pediu uma espera de {exc.seconds} segundos. Tente novamente após esse prazo.') from None
            except PROTECTED_ERRORS:
                status = 'rejected'
                raise UserError('O Telegram não permite encaminhar estas mensagens. Confira a proteção e o acesso.') from None
            except errors.RPCError as exc:
                if 400 <= exc.code < 500:
                    status = 'rejected'
                    raise UserError('O Telegram recusou o encaminhamento. Confira as permissões e o tópico de destino.') from None
            except (TimeoutError, OSError):
                pass
            finally:
                with self.store.lock, self.store.conn:
                    self.store.conn.execute(
                        'update media_forward_receipts set status=? where fingerprint=?', (status, fingerprint),
                    )
            return status
