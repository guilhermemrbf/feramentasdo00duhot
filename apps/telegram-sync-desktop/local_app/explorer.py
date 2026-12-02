from dataclasses import dataclass
from datetime import datetime
from io import BytesIO
from typing import Generic, TypeVar

from telethon import types, utils
from telethon.tl.functions.channels import GetForumTopicsByIDRequest, GetForumTopicsRequest

from .domain import UserError


T = TypeVar('T')
Cursor = TypeVar('Cursor')


@dataclass(frozen=True)
class Page(Generic[T, Cursor]):
    items: tuple[T, ...]
    next_offset: Cursor | None = None


@dataclass(frozen=True)
class Source:
    peer_id: int
    title: str
    username: str | None
    kind: str
    protected: bool
    forum: bool


@dataclass(frozen=True)
class Topic:
    id: int
    title: str
    closed: bool = False
    hidden: bool = False


@dataclass(frozen=True)
class TopicCursor:
    date: datetime | None
    message_id: int
    topic_id: int


@dataclass(frozen=True)
class MediaPreview:
    id: int
    name: str
    kind: str
    size: int | None
    date: datetime
    caption: str = ''


def source_info(entity):
    if not isinstance(entity, (types.Chat, types.Channel)) or any(
        getattr(entity, field, False) for field in ('left', 'deactivated', 'migrated_to')
    ):
        return None
    return Source(
        peer_id=utils.get_peer_id(entity),
        title=entity.title,
        username=getattr(entity, 'username', None),
        kind='channel' if getattr(entity, 'broadcast', False) else 'group',
        protected=bool(getattr(entity, 'noforwards', False)),
        forum=bool(getattr(entity, 'forum', False)),
    )


def managed_destination(entity):
    if getattr(entity, 'creator', False):
        return True
    rights = getattr(entity, 'admin_rights', None)
    if getattr(entity, 'broadcast', False):
        return bool(rights and rights.post_messages)
    return bool(rights) or not any(
        getattr(getattr(entity, field, None), permission, False)
        for field in ('banned_rights', 'default_banned_rights')
        for permission in ('view_messages', 'send_messages')
    )


async def list_sources(tg, limit=100, offset=0, *, destination_only=False):
    """Page dialogs in Telegram order, skipping direct conversations."""
    limit = max(1, min(100, limit))
    remaining = max(0, offset)
    items = []
    async for dialog in tg.iter_dialogs(ignore_migrated=True):
        source = source_info(dialog.entity)
        if not source or (destination_only and not managed_destination(dialog.entity)):
            continue
        if remaining:
            remaining -= 1
            continue
        if len(items) == limit:
            return Page(tuple(items), offset + limit)
        items.append(source)
    return Page(tuple(items))


async def resolve_source(tg, peer_id, *, allow_protected=False):
    try:
        peer_id = int(peer_id)
    except (TypeError, ValueError):
        raise UserError('Escolha um grupo ou canal na lista.') from None
    if peer_id >= 0:
        raise UserError('Escolha um grupo ou canal na lista.')
    try:
        entity = await tg.get_entity(peer_id)
    except ValueError:
        entity = None
        # An encrypted StringSession does not persist Telethon's dialog cache.
        async for dialog in tg.iter_dialogs(ignore_migrated=True):
            source = source_info(dialog.entity)
            if source and source.peer_id == peer_id:
                entity = dialog.entity
                break
    source = source_info(entity)
    if not source or source.peer_id != peer_id:
        raise UserError('Não foi possível acessar este grupo ou canal com a conta conectada.')
    if source.protected and not allow_protected:
        raise UserError('O Telegram protege o conteúdo deste grupo ou canal contra cópia.')
    return entity


def _forum_topic(topic):
    return Topic(topic.id, topic.title, bool(topic.closed), bool(topic.hidden))


async def list_topics(tg, peer_id, limit=50, offset=None, search=''):
    entity = await resolve_source(tg, peer_id, allow_protected=True)
    if not entity.forum:
        return Page(())
    cursor = offset or TopicCursor(None, 0, 0)
    result = await tg(GetForumTopicsRequest(
        channel=entity,
        offset_date=cursor.date,
        offset_id=cursor.message_id,
        offset_topic=cursor.topic_id,
        limit=max(1, min(100, limit)),
        q=search.strip()[:128] or None,
    ))
    topics = tuple(topic for topic in result.topics if isinstance(topic, types.ForumTopic))
    if not topics:
        return Page(())
    last = topics[-1]
    date = next((message.date for message in result.messages if (
        message.id == last.top_message and getattr(message, 'date', None)
    )), None)
    after = TopicCursor(date, last.top_message, last.id)
    # The API may return fewer topics than asked even if there's a next page.
    return Page(tuple(_forum_topic(topic) for topic in topics), after if after != cursor else None)


async def resolve_topic(tg, entity, topic_id, *, writable=False):
    if not getattr(entity, 'forum', False) or not isinstance(topic_id, int) or topic_id < 1:
        raise UserError('Escolha um tópico deste grupo.')
    result = await tg(GetForumTopicsByIDRequest(channel=entity, topics=[topic_id]))
    for topic in result.topics:
        if isinstance(topic, types.ForumTopic) and topic.id == topic_id:
            if writable and (topic.closed or topic.hidden):
                raise UserError('Este tópico está fechado ou oculto. Escolha um tópico ativo.')
            return _forum_topic(topic)
    raise UserError('O tópico selecionado não está mais disponível.')


def message_in_topic(message, topic_id):
    if topic_id is None:
        return True
    header = getattr(message, 'reply_to', None)
    if topic_id == 1:
        return not getattr(header, 'forum_topic', False) and not isinstance(
            getattr(message, 'action', None), types.MessageActionTopicCreate
        )
    if message.id == topic_id:
        return True
    if not getattr(header, 'forum_topic', False):
        return False
    return (getattr(header, 'reply_to_top_id', None) or getattr(header, 'reply_to_msg_id', None)) == topic_id


def is_protected(message):
    media = getattr(message, 'media', None)
    return (
        bool(getattr(message, 'noforwards', False) or getattr(message, 'ttl_period', None)
             or getattr(media, 'ttl_seconds', None))
        or isinstance(media, (types.MessageMediaPaidMedia, types.MessageMediaStory))
    )


async def iter_messages(tg, peer_id, topic_id=None, **kwargs):
    entity, reply_to = await _message_source(tg, peer_id, topic_id)
    if reply_to is not None:
        kwargs['reply_to'] = reply_to
    async for message in tg.iter_messages(entity, **kwargs):
        if message_in_topic(message, topic_id):
            yield message


async def _message_source(tg, peer_id, topic_id):
    entity = await resolve_source(tg, peer_id)
    if topic_id is not None:
        await resolve_topic(tg, entity, topic_id)
    return entity, topic_id if topic_id not in (None, 1) else None


def media_preview(message):
    if is_protected(message):
        return None
    media = getattr(message, 'media', None)
    photo = media.photo if isinstance(media, types.MessageMediaPhoto) else None
    document = media.document if isinstance(media, types.MessageMediaDocument) else None
    if not isinstance(photo, types.Photo) and not isinstance(document, types.Document):
        return None
    file = getattr(message, 'file', None)
    if photo:
        kind = 'Foto'
    else:
        attrs = document.attributes
        mime = document.mime_type or ''
        if any(isinstance(attr, types.DocumentAttributeSticker) for attr in attrs):
            kind = 'Sticker'
        elif mime == 'image/gif' or any(isinstance(attr, types.DocumentAttributeAnimated) for attr in attrs):
            kind = 'Animação'
        elif any(isinstance(attr, types.DocumentAttributeAudio) and attr.voice for attr in attrs):
            kind = 'Mensagem de voz'
        elif mime.startswith('video/'):
            kind = 'Vídeo'
        elif mime.startswith('audio/'):
            kind = 'Áudio'
        else:
            kind = 'Documento'
    name = getattr(file, 'name', None) or f'{kind} {message.id}'
    caption = (getattr(message, 'message', '') or '')[:1000]
    return MediaPreview(message.id, name, kind, getattr(file, 'size', None), message.date, caption)


async def list_recent_media(tg, peer_id, topic_id=None, offset=0):
    entity, reply_to = await _message_source(tg, peer_id, topic_id)
    items = []
    scanned = 0
    cursor = None
    async for message in tg.iter_messages(entity, limit=81, offset_id=offset, reply_to=reply_to):
        if scanned == 80:
            return Page(tuple(items), cursor)
        scanned += 1
        cursor = message.id
        item = media_preview(message) if message_in_topic(message, topic_id) else None
        if item:
            items.append(item)
    return Page(tuple(items))


def _thumbnail_sizes(media):
    if isinstance(media, types.MessageMediaPhoto) and isinstance(media.photo, types.Photo):
        return media.photo.sizes
    if isinstance(media, types.MessageMediaDocument) and isinstance(media.document, types.Document):
        return media.document.thumbs or ()
    return ()


async def preview_thumbnail(tg, peer_id, topic_id, message_id):
    # Resolve access and protections again. A list result may be stale when the user selects it.
    from PIL import Image, UnidentifiedImageError

    entity, _reply_to = await _message_source(tg, peer_id, topic_id)
    message = await tg.get_messages(entity, ids=message_id)
    if not message or not message_in_topic(message, topic_id) or not media_preview(message):
        return None
    if getattr(message.media, 'spoiler', False):
        return None

    candidates = []
    for thumbnail in _thumbnail_sizes(message.media):
        if isinstance(thumbnail, types.PhotoStrippedSize):
            if len(thumbnail.bytes) <= 192 * 1024:
                candidates.append((0, thumbnail))
        elif isinstance(thumbnail, (types.PhotoSize, types.PhotoCachedSize)):
            size = thumbnail.size if isinstance(thumbnail, types.PhotoSize) else len(thumbnail.bytes)
            if 0 < size <= 192 * 1024 and 0 < thumbnail.w <= 512 and 0 < thumbnail.h <= 512:
                candidates.append((thumbnail.w * thumbnail.h, thumbnail))
    if not candidates:
        return None
    # Always request a Telegram thumbnail. Never transfer the original media for a preview.
    data = await tg.download_media(message, file=bytes, thumb=max(candidates, key=lambda item: item[0])[1])
    if not data or len(data) > 256 * 1024:
        return None
    try:
        with Image.open(BytesIO(data), formats=('JPEG', 'PNG', 'WEBP')) as image:
            if image.width > 512 or image.height > 512:
                return None
            image.thumbnail((260, 150))
            with BytesIO() as png:
                image.convert('RGB').save(png, format='PNG')
                return png.getvalue()
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError):
        return None
