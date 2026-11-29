import unittest
from datetime import datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import UUID
from zipfile import ZipFile

from telethon import errors, types

from download_worker import PermanentDownloadError, archive_chunks, item_path, process_download


OWNER = UUID("10000000-1111-4111-a111-111111111111")
JOB = UUID("20000000-2222-4222-a222-222222222222")
NOW = datetime(2026, 11, 28, tzinfo=timezone.utc)
CATEGORIES = ["photo", "video", "gif", "voice", "music", "audio", "sticker", "document", "other"]


def message(message_id, *, media_id=None, attributes=(), mime="application/pdf", protected=False,
            ephemeral=False, date=NOW, name="../pastas\\report.pdf", photo=False):
    media_id = media_id or message_id
    if photo:
        media = types.MessageMediaPhoto(
            photo=types.Photo(media_id, 0, b"", NOW, [], 1)
        )
    else:
        media = types.MessageMediaDocument(
            document=types.Document(media_id, 0, b"", NOW, mime, 4, 1, list(attributes)),
            ttl_seconds=10 if ephemeral else None,
        )
    return SimpleNamespace(
        id=message_id, media=media, noforwards=protected, ttl_period=None,
        file=SimpleNamespace(name=name, ext=".jpg" if photo else None, size=4), date=date,
    )


class Repository:
    def __init__(self, job):
        self.job = job
        self.source = SimpleNamespace(noforwards=False)
        self.items = {}
        self.skipped = 0
        self.received = []
        self.paused = False

    async def resolve(self, _client, _source):
        return self.source

    async def observe(self, _job, message_id, item, skipped):
        self.job["cursor"] = message_id
        self.job["scanned"] += 1
        if item and item["media_key"] not in self.items:
            self.items[item["media_key"]] = {**item, "id": message_id, "message_id": message_id,
                                             "attempts": 0, "status": "pending"}
        elif item or skipped:
            self.skipped += 1

    async def finish_scan(self, _job):
        self.job["discovery_done"] = True

    async def next_item(self, _job):
        return next((item for item in self.items.values() if item["status"] == "pending"), None)

    async def running(self, _job):
        return not self.paused

    async def progress(self, _job, item, size):
        self.received.append((item["id"], size))

    async def finish_item(self, _job, item, status, size, reason):
        item.update(status=status, bytes=size, reason=reason)


class Client:
    def __init__(self, messages=()):
        self.messages = {m.id: m for m in messages}
        self.get_messages = AsyncMock(side_effect=self._get_message)
        self.download_media = AsyncMock(side_effect=self._download_media)
        self.scan_offsets = []

    async def iter_messages(self, _source, *, offset_id, limit):
        self.scan_offsets.append(offset_id)
        ids = sorted((i for i in self.messages if not offset_id or i < offset_id), reverse=True)
        for message_id in ids[:limit]:
            yield self.messages[message_id]

    async def _get_message(self, _source, *, ids):
        return self.messages.get(ids)

    async def _download_media(self, _message, *, file, progress_callback):
        file.write(b"test")
        await progress_callback(4, 4)
        return file


class DownloadWorkerTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.job = dict(id=JOB, user_id=OWNER, source_id="-10011111", categories=CATEGORIES,
                        since=None, message_limit=None, cursor=None, scanned=0, discovery_done=False)
        self.repo = Repository(self.job)
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)

    async def process(self, client):
        return await process_download(dict(self.job), client, self.repo, self.root)

    async def test_categorizes_supported_media_and_skips_protected_and_ephemeral(self):
        voice = types.DocumentAttributeAudio(duration=1, voice=True)
        music = types.DocumentAttributeAudio(duration=1, performer="Artista")
        audio = types.DocumentAttributeAudio(duration=1)
        video = types.DocumentAttributeVideo(duration=1, w=10, h=10)
        sticker = types.DocumentAttributeSticker("", types.InputStickerSetEmpty())
        client = Client([
            message(1, photo=True),
            message(2, mime="video/mp4", attributes=[video]),
            message(3, mime="video/mp4", attributes=[video, types.DocumentAttributeAnimated()]),
            message(4, mime="audio/ogg", attributes=[voice]),
            message(5, mime="audio/mpeg", attributes=[music]),
            message(6, mime="audio/ogg", attributes=[audio]),
            message(7, mime="image/webp", attributes=[sticker]),
            message(8),
            message(9, mime="application/octet-stream"),
            message(10, protected=True),
            message(11, ephemeral=True),
        ])
        self.assertFalse(await self.process(client))
        self.assertTrue(await self.process(client))
        self.assertCountEqual((x["category"] for x in self.repo.items.values()), CATEGORIES)
        self.assertEqual(self.repo.skipped, 2)
        for item in self.repo.items.values():
            path = item_path(self.root, self.job, item)
            self.assertEqual(path.parent.name, item["category"])
            self.assertEqual(path.read_bytes(), b"test")
        self.assertTrue(self.repo.received)

    async def test_cursors_limits_deduplication_and_recovery_after_rename(self):
        self.job["message_limit"] = 110
        client = Client([message(i, media_id=1) for i in range(1, 120)])
        self.assertFalse(await self.process(client))
        self.assertEqual(self.job["scanned"], 100)
        self.assertTrue(await self.process(client))
        self.assertEqual(client.scan_offsets, [0, 20])
        self.assertEqual(self.job["scanned"], 110)
        self.assertEqual(self.repo.skipped, 109)
        client.download_media.assert_awaited_once()
        item = next(iter(self.repo.items.values()))
        item["status"] = "pending"
        self.assertTrue(await self.process(client))
        client.download_media.assert_awaited_once()

    async def test_period_stops_before_older_history(self):
        self.job["since"] = NOW - timedelta(days=7)
        client = Client([message(1, date=NOW - timedelta(days=8)), message(2)])
        self.assertTrue(await self.process(client))
        self.assertEqual(self.job["scanned"], 1)
        client.download_media.assert_awaited_once()

    async def test_protected_source_is_terminal(self):
        self.repo.source.noforwards = True
        with self.assertRaises(PermanentDownloadError):
            await self.process(Client([message(1)]))

    async def test_error_for_one_file_does_not_interrupt_other_files(self):
        client = Client([message(1), message(2)])
        async def download_media(item, **kwargs):
            if item.id == 2:
                raise TimeoutError("do not return private network details")
            return await client._download_media(item, **kwargs)
        client.download_media.side_effect = download_media
        self.assertTrue(await self.process(client))
        outcomes = {item["message_id"]: item for item in self.repo.items.values()}
        self.assertEqual(outcomes[1]["status"], "downloaded")
        self.assertEqual(outcomes[2]["status"], "failed")
        self.assertNotIn("private network details", outcomes[2]["reason"])
        self.assertEqual(client.download_media.await_count, 3)

    async def test_floodwait_remains_queued_and_pause_keeps_its_checkpoint(self):
        client = Client([message(1)])
        client.download_media.side_effect = errors.FloodWaitError(None, capture=10)
        with self.assertRaises(errors.FloodWaitError):
            await self.process(client)
        item = next(iter(self.repo.items.values()))
        self.assertEqual(item["status"], "pending")
        self.repo.paused = True
        self.assertFalse(await self.process(client))
        self.assertEqual(self.job["cursor"], 1)
        client.download_media.side_effect = client._download_media
        self.repo.paused = False
        self.assertTrue(await self.process(client))

    async def test_pause_mid_file_cleans_partial_output_and_keeps_item_pending(self):
        client = Client([message(1)])
        async def pause_in_download(message, **kwargs):
            self.repo.paused = True
            return await client._download_media(message, **kwargs)
        client.download_media.side_effect = pause_in_download
        self.assertFalse(await self.process(client))
        item = next(iter(self.repo.items.values()))
        self.assertEqual(item["status"], "pending")
        self.assertFalse(item_path(self.root, self.job, item).exists())
        self.assertEqual(list(self.root.rglob("*.part")), [])

    async def test_filename_cannot_escape_job_directory(self):
        with self.assertRaises(ValueError):
            item_path(self.root, self.job, {"category": "document", "filename": "../secrets.txt"})

    async def test_archive_stream_has_safe_category_paths_and_each_downloaded_file(self):
        client = Client([message(1), message(2, photo=True)])
        self.assertTrue(await self.process(client))
        archive_job = {**self.job, "source_title": "../../Conta: teste"}
        chunks = list(archive_chunks(self.root, archive_job, self.repo.items.values()))
        self.assertGreater(len(chunks), 2)
        with ZipFile(BytesIO(b"".join(chunks))) as archive:
            self.assertEqual(len(archive.namelist()), 2)
            for name in archive.namelist():
                self.assertRegex(name, r"^Telegram Sync/Conta_ teste/(Documentos|Fotos)/")
                self.assertEqual(archive.read(name), b"test")


if __name__ == "__main__":
    unittest.main()
