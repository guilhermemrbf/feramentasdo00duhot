"""Local, opt-in mirroring for posts in managed Telegram channels and topics."""
import copy
import hashlib
import json
import sqlite3
import time
from urllib.parse import urlsplit

from telethon import errors, types

from .domain import UserError
from .engine import safe_error

MEDIA = (types.MessageMediaPhoto, types.MessageMediaDocument)
RATE_LIMIT = (errors.FloodWaitError, errors.FloodPremiumWaitError)
UNKNOWN_SEND = 'Envio sem confirmação. Confira o destino. Esta operação não repetirá esse envio.'


def validate_rules(rules):
    def valid_url(value):
        try:
            parsed = urlsplit(value)
            return (parsed.scheme == 'https' and bool(parsed.hostname)
                    and not parsed.username and not parsed.password
                    and not any(c.isspace() for c in value))
        except ValueError:
            return False

    if len(rules) > 20 or any(
        len(original) > 2048 or len(target) > 2048 or not valid_url(original) or not valid_url(target)
        for original, target in rules.items()
    ):
        raise UserError('Informe até 20 pares de links HTTPS completos.')
    return rules


def replace_links(text, entities, rules):
    raw = text.encode('utf-16-le')
    rewritten = copy.deepcopy(entities or [])
    for entity in sorted(rewritten, key=lambda item: item.offset, reverse=True):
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
    return raw.decode('utf-16-le'), [item for item in rewritten if item.length > 0]


def eligible(message):
    if not isinstance(message, types.Message):
        return False
    media = message.media
    return (
        not message.noforwards and not message.ttl_period and not message.reply_markup
        and not getattr(media, 'ttl_seconds', None)
        and (media is None or isinstance(media, (*MEDIA, types.MessageMediaWebPage)))
    )


def content(message, rules):
    text, entities = replace_links(message.message or '', message.entities, rules)
    media = message.media if isinstance(message.media, MEDIA) else None
    if len(text.encode('utf-16-le')) // 2 > (1024 if media else 4096):
        raise ValueError('A publicação ultrapassou o limite do Telegram após trocar os links.')
    return text, entities, media


def version(message):
    digest = hashlib.sha256((message.message or '').encode())
    media = getattr(message.media, 'photo', None) or getattr(message.media, 'document', None)
    digest.update(str(getattr(media, 'id', None)).encode())
    for entity in message.entities or []:
        digest.update(bytes(entity))
    return digest.hexdigest()


class AutomationStore:
    def __init__(self, store):
        self.store = store
        with store.lock, store.conn:
            store.conn.executescript('''
                create table if not exists native_telegram_automations (
                    id integer primary key, account text not null, source text not null,
                    destination text not null, source_topic integer, destination_topic integer,
                    source_title text not null, destination_title text not null,
                    rules text not null, cursor integer not null, state text not null default 'active',
                    copied integer not null default 0, edited integer not null default 0,
                    skipped integer not null default 0, next_run real not null default 0, note text
                );
                create table if not exists native_telegram_automation_posts (
                    job_id integer not null references native_telegram_automations(id),
                    source_id integer not null, destination_id integer, source_version text not null,
                    checked real not null default 0, primary key(job_id,source_id)
                );
                create index if not exists native_telegram_automation_edits
                    on native_telegram_automation_posts(job_id,checked,source_id);
            ''')
            store.conn.execute("""
                update native_telegram_automations set state='attention', note=?
                where state in ('active','paused') and exists (
                    select 1 from native_telegram_automation_posts p
                    where p.job_id=native_telegram_automations.id and p.destination_id is null)
            """, (UNKNOWN_SEND,))

    def rows(self):
        with self.store.lock:
            return [dict(row) for row in self.store.conn.execute(
                'select * from native_telegram_automations order by id desc'
            )]

    def row(self, job_id):
        with self.store.lock:
            row = self.store.conn.execute(
                'select * from native_telegram_automations where id=?', (job_id,)
            ).fetchone()
        if row is None:
            raise UserError('Automação não encontrada.')
        return dict(row)

    def create(self, account, source, destination, source_topic, destination_topic,
               source_title, destination_title, rules, cursor):
        with self.store.lock, self.store.conn:
            # Treat edges at chat level to prevent loops through different topic choices.
            edges = self.store.conn.execute(
                "select source,destination from native_telegram_automations where state<>'stopped'"
            ).fetchall()
            if any(edge['source'] == source and edge['destination'] == destination for edge in edges):
                raise UserError('Já existe uma automação entre esses grupos ou canais.')
            frontier, visited = [destination], set()
            while frontier:
                current = frontier.pop()
                if current == source:
                    raise UserError('Essa configuração criaria um ciclo de publicações.')
                if current in visited:
                    continue
                visited.add(current)
                frontier.extend(edge['destination'] for edge in edges if edge['source'] == current)
            cursor = self.store.conn.execute("""
                insert into native_telegram_automations
                  (account,source,destination,source_topic,destination_topic,source_title,destination_title,rules,cursor)
                values (?,?,?,?,?,?,?,?,?)
            """, (account, source, destination, source_topic, destination_topic,
                  source_title, destination_title, json.dumps(rules), cursor))
            return self.row(cursor.lastrowid)

    def status(self, job_id, state, note=None, next_run=0):
        with self.store.lock, self.store.conn:
            self.store.conn.execute(
                'update native_telegram_automations set state=?,note=?,next_run=? where id=?',
                (state, note, next_run, job_id)
            )

    def pause_all(self):
        with self.store.lock, self.store.conn:
            self.store.conn.execute(
                "update native_telegram_automations set state='paused' where state='active'"
            )

    def skip(self, job_id, cursor, count):
        with self.store.lock, self.store.conn:
            self.store.conn.execute("""
                update native_telegram_automations set cursor=?,skipped=skipped+? where id=?
            """, (cursor, count, job_id))

    def reserve(self, job_id, messages):
        with self.store.lock, self.store.conn:
            self.store.conn.executemany("""
                insert into native_telegram_automation_posts(job_id,source_id,source_version)
                values(?,?,?)
            """, [(job_id, message.id, version(message)) for message in messages])

    def release(self, job_id, messages):
        with self.store.lock, self.store.conn:
            self.store.conn.executemany("""
                delete from native_telegram_automation_posts
                where job_id=? and source_id=? and destination_id is null
            """, [(job_id, message.id) for message in messages])

    def confirm(self, job_id, messages, sent):
        with self.store.lock, self.store.conn:
            self.store.conn.executemany("""
                update native_telegram_automation_posts set destination_id=?
                where job_id=? and source_id=?
            """, [(post.id, job_id, message.id) for message, post in zip(messages, sent)])
            self.store.conn.execute("""
                update native_telegram_automations set cursor=?,copied=copied+? where id=?
            """, (messages[-1].id, len(sent), job_id))

    def edits(self, job_id):
        with self.store.lock:
            return self.store.conn.execute("""
                select source_id,destination_id,source_version from native_telegram_automation_posts
                where job_id=? and destination_id is not null order by checked,source_id limit 30
            """, (job_id,)).fetchall()

    def checked(self, job_id, mapping, current, edited):
        with self.store.lock, self.store.conn:
            self.store.conn.execute("""
                update native_telegram_automation_posts set source_version=?,checked=?
                where job_id=? and source_id=?
            """, (current, time.time(), job_id, mapping['source_id']))
            if edited:
                self.store.conn.execute("""
                    update native_telegram_automations set edited=edited+1 where id=?
                """, (job_id,))


class Automation:
    def __init__(self, engine):
        self.engine = engine
        self.db = AutomationStore(engine.store)

    def pause_all(self):
        self.db.pause_all()

    async def resolve(self, tg, peer, *, origin):
        from .explorer import resolve_source
        entity = await resolve_source(tg, int(peer), allow_protected=not origin)
        permissions = await tg.get_permissions(entity, 'me')
        if not permissions or not (permissions.is_creator or permissions.is_admin):
            raise UserError('A conta precisa administrar a origem e o destino.')
        if not origin and getattr(entity, 'broadcast', False) and not (
            permissions.is_creator or (
                getattr(permissions, 'post_messages', False) and getattr(permissions, 'edit_messages', False)
            )
        ):
            raise UserError('A conta precisa publicar e editar publicações no destino.')
        return entity

    async def create(self, source, destination, rules, confirmed, source_topic=None, destination_topic=None):
        from .explorer import resolve_topic

        source, destination = str(source), str(destination)
        if not confirmed or source == destination:
            raise UserError('Escolha origem e destino diferentes e confirme a autorização.')
        rules = validate_rules(rules)
        async with self.engine.lock:
            tg = await self.engine.connected()
            account = await tg.get_me()
            source_entity = await self.resolve(tg, source, origin=True)
            destination_entity = await self.resolve(tg, destination, origin=False)
            if source_topic is not None:
                await resolve_topic(tg, source_entity, source_topic)
            if destination_topic is not None:
                await resolve_topic(tg, destination_entity, destination_topic, writable=True)
            newest = await tg.get_messages(source_entity, limit=1)
            cursor = newest[0].id if newest else 0
            return self.db.create(
                str(account.id), source, destination, source_topic, destination_topic,
                source_entity.title, destination_entity.title, rules, cursor
            )

    async def control(self, job_id, action):
        row = self.db.row(job_id)
        if action == 'pause' and row['state'] == 'active':
            self.db.status(job_id, 'paused')
        elif action == 'stop' and row['state'] != 'stopped':
            self.db.status(job_id, 'stopped', row['note'])
        elif action == 'resume' and row['state'] == 'paused':
            self.db.status(job_id, 'active')
        else:
            raise UserError('Essa mudança não está disponível para a automação selecionada.')

    async def tick(self):
        if self.engine.lock.locked():
            return
        due = [row for row in self.db.rows() if row['state'] == 'active' and row['next_run'] <= time.time()]
        if due:
            async with self.engine.lock:
                await self.run(min(due, key=lambda row: (row['next_run'], row['id']))['id'])

    async def records(self, tg, source, job):
        from .explorer import iter_messages

        # For General, scan the raw page and advance past messages of other topics.
        # Filtering the page before persisting the cursor could stall on a busy forum.
        def history(**kwargs):
            if not job['source_topic'] or job['source_topic'] == 1:
                return tg.iter_messages(source, reverse=True, **kwargs)
            return iter_messages(tg, int(job['source']), topic_id=job['source_topic'],
                                 reverse=True, **kwargs)

        latest = [entry async for entry in history(min_id=job['cursor'], limit=25)]
        if latest and getattr(latest[-1], 'grouped_id', None):
            last = latest[-1]
            async for entry in history(min_id=last.id, limit=10):
                if entry.grouped_id != last.grouped_id:
                    break
                latest.append(entry)
        return latest

    async def run(self, job_id):
        from .explorer import message_in_topic, resolve_topic

        job = self.db.row(job_id)
        if job['state'] != 'active':
            return
        try:
            tg = await self.engine.connected(force=False)
            if str((await tg.get_me()).id) != job['account']:
                raise UserError('Reconecte a conta Telegram que criou esta automação para retomá-la.')
            source = await self.resolve(tg, job['source'], origin=True)
            destination = await self.resolve(tg, job['destination'], origin=False)
            if job['destination_topic'] is not None:
                await resolve_topic(tg, destination, job['destination_topic'], writable=True)
            rules = json.loads(job['rules'])
            records = await self.records(tg, source, job)
            groups = []
            for message in records:
                album = getattr(message, 'grouped_id', None)
                if album and groups and getattr(groups[-1][0], 'grouped_id', None) == album:
                    groups[-1].append(message)
                else:
                    groups.append([message])
            for group in groups:
                if self.db.row(job_id)['state'] != 'active':
                    return
                try:
                    items = [
                        content(message, rules) for message in group
                    ] if all(eligible(message) and message_in_topic(message, job['source_topic'])
                             for message in group) else []
                except ValueError:
                    items = []
                if not items or any(not text and not media for text, _, media in items) or (
                    len(items) > 1 and not all(media for _, _, media in items)
                ):
                    self.db.skip(job_id, group[-1].id, len(group))
                    continue
                await self.publish(tg, destination, job, group, items)
            await self.review_edits(tg, source, destination, job, rules)
        except RATE_LIMIT as reason:
            self.defer(job_id, max(2, reason.seconds), f'Aguardando {reason.seconds} s solicitados pelo Telegram.')
        except Exception as reason:
            if self.db.row(job_id)['state'] == 'active':
                self.db.status(job_id, 'paused', safe_error(reason))
        else:
            self.defer(job_id, 8)

    def defer(self, job_id, seconds, note=None):
        with self.engine.store.lock, self.engine.store.conn:
            self.engine.store.conn.execute("""
                update native_telegram_automations set next_run=?,note=? where id=? and state='active'
            """, (time.time() + seconds, note, job_id))

    async def publish(self, tg, destination, job, messages, items):
        job_id = job['id']
        try:
            self.db.reserve(job_id, messages)
        except sqlite3.IntegrityError:
            self.db.status(job_id, 'attention', UNKNOWN_SEND)
            return
        try:
            text, entities, media = items[0]
            topic = job['destination_topic']
            opts = {'parse_mode': None, 'reply_to': topic if topic and topic != 1 else None}
            if len(items) > 1:
                sent = await tg.send_file(destination, [item[2] for item in items],
                                          caption=[item[0] for item in items],
                                          formatting_entities=[item[1] for item in items], **opts)
            elif media:
                sent = [await tg.send_file(destination, media, caption=text,
                                           formatting_entities=entities, **opts)]
            else:
                sent = [await tg.send_message(
                    destination, text, formatting_entities=entities,
                    link_preview=isinstance(messages[0].media, types.MessageMediaWebPage), **opts
                )]
            if len(sent) != len(messages) or any(not getattr(post, 'id', None) for post in sent):
                self.db.status(job_id, 'attention', UNKNOWN_SEND)
                return
            self.db.confirm(job_id, messages, sent)
        except RATE_LIMIT:
            self.db.release(job_id, messages)
            raise
        except Exception:
            self.db.status(job_id, 'attention', UNKNOWN_SEND)

    async def review_edits(self, tg, source, destination, job, rules):
        mappings = self.db.edits(job['id'])
        if not mappings or self.db.row(job['id'])['state'] != 'active':
            return
        records = await tg.get_messages(source, ids=[row['source_id'] for row in mappings])
        lookup = {entry.id: entry for entry in records if entry}
        for row in mappings:
            if self.db.row(job['id'])['state'] != 'active':
                return
            message = lookup.get(row['source_id'])
            before = row['source_version']
            after = before
            edited = False
            if eligible(message) and version(message) != before:
                try:
                    text, entities, media = content(message, rules)
                except ValueError:
                    text, media = '', None
                if text or media:
                    try:
                        await tg.edit_message(
                            destination, row['destination_id'], text=text, file=media,
                            formatting_entities=entities, parse_mode=None,
                            link_preview=isinstance(message.media, types.MessageMediaWebPage)
                        )
                    except errors.MessageNotModifiedError:
                        pass
                    except (errors.MessageIdInvalidError, errors.MessageEditTimeExpiredError):
                        pass
                    else:
                        edited = True
                    after = version(message)
            self.db.checked(job['id'], row, after, edited)
