"""Process one bounded batch of a persisted Telegram download operation."""

import errno
import mimetypes
import os
import re
import time
import unicodedata
from pathlib import Path
from uuid import UUID
from zipfile import ZIP_STORED, ZipFile

from telethon import errors, types

FOLDERS = {
    "photo": "Fotos", "video": "Vídeos", "gif": "Animações", "voice": "Mensagens de voz",
    "music": "Músicas", "audio": "Áudios", "sticker": "Figurinhas",
    "document": "Documentos", "other": "Outros arquivos",
}
CATEGORIES = frozenset(FOLDERS)
SCAN_BATCH = 100
DOWNLOAD_BATCH = 8
RETRYABLE = (TimeoutError, ConnectionError, errors.ServerError, errors.FileReferenceExpiredError)
LOST_ACCESS = (errors.UnauthorizedError, errors.AuthKeyError, errors.ChannelPrivateError)
RATE_LIMIT = (errors.FloodWaitError, errors.FloodPremiumWaitError)


class PermanentDownloadError(Exception):
    """A public, sanitized error requiring user action before retrying."""


class DownloadPaused(Exception):
    """The user paused the job while a file was being transferred."""


class IncompleteDownload(Exception):
    """The provider did not deliver the full expected file."""


def protected(message):
    return bool(
        getattr(message, "noforwards", False)
        or getattr(message, "ttl_period", None)
        or getattr(getattr(message, "media", None), "ttl_seconds", None)
    )


def document_category(document):
    attributes = document.attributes
    mime = document.mime_type
    if any(isinstance(attr, (types.DocumentAttributeSticker, types.DocumentAttributeCustomEmoji))
           for attr in attributes):
        return "sticker"
    if mime == "image/gif" or any(isinstance(attr, types.DocumentAttributeAnimated) for attr in attributes):
        return "gif"
    for attr in attributes:
        if isinstance(attr, types.DocumentAttributeAudio):
            if attr.voice:
                return "voice"
            return "music" if attr.performer or attr.title else "audio"
    if mime.startswith("video/") or any(isinstance(attr, types.DocumentAttributeVideo) for attr in attributes):
        return "video"
    if mime.startswith("audio/"):
        return "audio"
    if mime.startswith("text/") or mime.startswith("application/") and mime != "application/octet-stream":
        return "document"
    return "other"


def safe_segment(name, default):
    name = re.sub(r"[^\w .-]+", "_", name).strip(" ._-")
    return name.encode("utf-8")[:120].decode("utf-8", "ignore").rstrip(" ._-") or default


def safe_filename(name, extension, identity):
    name = unicodedata.normalize("NFKC", name or "").replace("\\", "/").rsplit("/", 1)[-1]
    stem, original_ext = os.path.splitext(name)
    stem = safe_segment(stem, "arquivo")
    ext = next((ext.lower() for ext in (original_ext, extension) if re.fullmatch(r"\.[a-zA-Z0-9]{1,12}", ext or "")), "")
    return f"{stem}-{identity}{ext}"


def candidate(message):
    media = getattr(message, "media", None)
    # Ignore previews, paid media and other wrappers, even if they expose a photo.
    if isinstance(media, types.MessageMediaPhoto) and isinstance(media.photo, types.Photo):
        category, key, ext, size = "photo", f"photo-{media.photo.id}", ".jpg", None
    elif isinstance(media, types.MessageMediaDocument) and isinstance(media.document, types.Document):
        doc = media.document
        category = document_category(doc)
        key, ext, size = f"document-{doc.id}", mimetypes.guess_extension(doc.mime_type), doc.size
    else:
        return None
    name = getattr(getattr(message, "file", None), "name", None)
    if category == "photo":
        name = None
    return {"media_key": key, "category": category, "filename": safe_filename(name, ext, key), "size": size}


def item_path(root: Path, job, item) -> Path:
    """Return a path confined to this authenticated owner's operation."""
    category = item["category"]
    filename = item["filename"]
    if category not in CATEGORIES or not re.fullmatch(r"[\w .-]{1,160}", filename) or filename in (".", ".."):
        raise ValueError("Caminho de download inválido.")
    root = root.resolve()
    expected = root / str(UUID(str(job["user_id"]))) / str(UUID(str(job["id"]))) / category / filename
    if expected.resolve() != expected:
        raise ValueError("Caminho de download inválido.")
    return expected


class ArchiveOutput:
    """A nonseekable ZIP sink that discards chunks once the caller sends them."""

    def __init__(self):
        self.chunks = []
        self.offset = 0

    def write(self, data):
        if data:
            self.chunks.append(data)
        self.offset += len(data)
        return len(data)

    def tell(self):
        return self.offset

    def flush(self):
        pass

    def drain(self):
        chunks, self.chunks = self.chunks, []
        return chunks


def archive_chunks(root, job, items):
    """Stream a ZIP64 download directly from completed files, without copying them."""
    title = safe_segment(unicodedata.normalize("NFKC", job["source_title"]), "Grupo ou canal")
    output = ArchiveOutput()
    with ZipFile(output, "w", compression=ZIP_STORED, allowZip64=True) as archive:
        for item in items:
            path = item_path(root, job, item)
            entry = f"Telegram Sync/{title}/{FOLDERS[item['category']]}/{path.name}"
            with path.open("rb") as source, archive.open(entry, "w", force_zip64=True) as target:
                while chunk := source.read(512 * 1024):
                    target.write(chunk)
                    yield from output.drain()
            yield from output.drain()
    yield from output.drain()


async def scan_batch(job, client, repo, source):
    remaining = job["message_limit"]
    if remaining is not None:
        remaining -= job["scanned"]
        if remaining <= 0:
            await repo.finish_scan(job)
            return True

    size = min(SCAN_BATCH, remaining) if remaining is not None else SCAN_BATCH
    scanned = 0
    checked = time.monotonic()
    async for message in client.iter_messages(source, offset_id=job["cursor"] or 0, limit=size):
        now = time.monotonic()
        if now - checked >= 1:
            if not await repo.running(job):
                return False
            checked = now
        if job["since"] is not None and message.date < job["since"]:
            await repo.finish_scan(job)
            return True
        item = None if protected(message) else candidate(message)
        downloadable = item is not None and item["category"] in job["categories"]
        skipped = getattr(message, "media", None) is not None and not downloadable
        await repo.observe(job, message.id, item if downloadable else None, skipped)
        scanned += 1

    done = scanned < size or scanned == remaining
    if done:
        await repo.finish_scan(job)
    return done


async def download_file(job, client, repo, root, item, source):
    for attempt in range(2):
        if not await repo.running(job):
            return False
        try:
            message = await client.get_messages(source, ids=item["message_id"])
            current = candidate(message) if message is not None and not protected(message) else None
            if not current or current["media_key"] != item["media_key"]:
                await repo.finish_item(job, item, "skipped", 0, "A mídia foi removida, alterada ou protegida.")
                return True
            path = item_path(root, job, item)
            size = await write_file(job, client, repo, item, message, path, current["size"])
        except DownloadPaused:
            return False
        except RATE_LIMIT:
            raise
        except LOST_ACCESS as exc:
            raise PermanentDownloadError("O acesso ao Telegram mudou. Confira a conexão e as permissões do grupo ou canal.") from exc
        except (IncompleteDownload, *RETRYABLE):
            if attempt == 0:
                continue
            await repo.finish_item(job, item, "failed", 0, "O arquivo não foi recebido por completo. Tente baixar novamente.")
        except OSError as exc:
            if exc.errno in (errno.ENOSPC, errno.EDQUOT):
                raise PermanentDownloadError("O espaço de armazenamento do Telegram Sync está indisponível.") from exc
            await repo.finish_item(job, item, "failed", 0, "Não foi possível gravar este arquivo. Tente baixar novamente.")
        except (ValueError, errors.RPCError):
            await repo.finish_item(job, item, "failed", 0, "Não foi possível baixar este arquivo. Confira se ele continua disponível.")
        else:
            await repo.finish_item(job, item, "downloaded", size, None)
        return True
    return False


async def write_file(job, client, repo, item, message, path, expected_size):
    if path.is_file():
        size = path.stat().st_size
        if size > 0 and (expected_size is None or size == expected_size):
            return size

    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_name(f".{path.name}.part")
    partial.unlink(missing_ok=True)
    last_update = -1.0

    async def progress(received, total):
        nonlocal last_update
        now = time.monotonic()
        if now - last_update >= 1 or received == total:
            if not await repo.running(job):
                raise DownloadPaused
            await repo.progress(job, item, received)
            last_update = now

    try:
        await repo.progress(job, item, 0)
        # A stream keeps the name fixed and prevents Telethon from choosing a path.
        with partial.open("xb") as stream:
            options = {}
            if isinstance(message.media, types.MessageMediaPhoto) and message.media.photo.video_sizes:
                options["thumb"] = message.media.photo.sizes[-1] if message.media.photo.sizes else None
                if options["thumb"] is None:
                    raise IncompleteDownload
            await client.download_media(message, file=stream, progress_callback=progress, **options)
            size = stream.tell()
            if size <= 0 or expected_size is not None and size != expected_size:
                raise IncompleteDownload
            stream.flush()
            os.fsync(stream.fileno())
        if not await repo.running(job):
            raise DownloadPaused
        partial.replace(path)
        return size
    finally:
        partial.unlink(missing_ok=True)


async def process_download(job, client, repo, root: Path) -> bool:
    """Return True once discovery and the queue are exhausted."""
    if not await repo.running(job):
        return False
    try:
        source = await repo.resolve(client, job["source_id"])
    except (ValueError, *LOST_ACCESS) as exc:
        raise PermanentDownloadError("Não foi possível acessar o grupo ou canal. Confira as permissões da conta conectada.") from exc
    if getattr(source, "noforwards", False):
        raise PermanentDownloadError("O grupo ou canal protege suas mídias contra download.")

    try:
        discovery_done = job["discovery_done"] or await scan_batch(job, client, repo, source)
        for _ in range(DOWNLOAD_BATCH):
            if not await repo.running(job):
                return False
            item = await repo.next_item(job)
            if item is None:
                return discovery_done
            if not await download_file(job, client, repo, root, item, source):
                return False
    except LOST_ACCESS as exc:
        raise PermanentDownloadError("O acesso ao Telegram mudou. Confira a conexão e as permissões do grupo ou canal.") from exc
    return False
