"""Database operations for persistent Telegram downloads."""
from contextlib import contextmanager

import psycopg


JOBS = """
select j.id,j.status,j.source_title,j.scanned,j.skipped + counts.skipped as skipped,
 j.active_bytes,j.current_file,j.discovery_done,j.created_at,j.error,counts.found,counts.downloaded,
 counts.failed,counts.pending,counts.bytes
from private.telegram_download_jobs j
cross join lateral (
 select count(*) as found, count(*) filter(where status='downloaded') as downloaded,
 count(*) filter(where status='failed') as failed, count(*) filter(where status='pending') as pending,
 count(*) filter(where status='skipped') as skipped, coalesce(sum(bytes) filter(where status='downloaded'),0) as bytes
 from private.telegram_download_items where job_id=j.id
) counts
"""


class Repository:
    def __init__(self, db, resolve, connection=None):
        self.db, self.resolve, self.connection = db, resolve, connection

    @contextmanager
    def transaction(self):
        if self.connection is None:
            with self.db() as conn:
                yield conn
        else:
            with self.connection.transaction():
                yield self.connection

    async def observe(self, job, message_id, item, skipped):
        with self.transaction() as conn:
            if item:
                result = conn.execute("""
                    insert into private.telegram_download_items(job_id,message_id,media_key,category,filename)
                    values (%s,%s,%s,%s,%s) on conflict (job_id,media_key) do nothing
                """, (job['id'], message_id, item['media_key'], item['category'], item['filename']))
                skipped = result.rowcount == 0
            conn.execute("""
                update private.telegram_download_jobs set cursor=%s,scanned=scanned+1,
                    skipped=skipped+%s,updated_at=now() where id=%s
            """, (message_id, int(skipped), job['id']))

    async def finish_scan(self, job):
        with self.transaction() as conn:
            conn.execute('update private.telegram_download_jobs set discovery_done=true where id=%s', (job['id'],))

    async def next_item(self, job):
        with self.transaction() as conn:
            return conn.execute("""
                select id,message_id,media_key,category,filename,attempts from private.telegram_download_items
                where job_id=%s and status='pending' order by sequence limit 1
            """, (job['id'],)).fetchone()

    async def progress(self, job, item, size):
        with self.transaction() as conn:
            conn.execute("""
                update private.telegram_download_jobs set active_bytes=%s,current_file=%s,updated_at=now()
                where id=%s
            """, (size, item['filename'], job['id']))

    async def finish_item(self, job, item, status, size, reason):
        with self.transaction() as conn:
            conn.execute("""
                update private.telegram_download_items set status=%s,bytes=%s,error=%s,attempts=attempts+1
                where id=%s and job_id=%s
            """, (status, size, reason, item['id'], job['id']))
            conn.execute("""
                update private.telegram_download_jobs set active_bytes=0,current_file=null,updated_at=now()
                where id=%s
            """, (job['id'],))

    async def running(self, job):
        with self.transaction() as conn:
            row = conn.execute('select status from private.telegram_download_jobs where id=%s', (job['id'],)).fetchone()
            return bool(row and row['status'] == 'running')

    def jobs(self, user, job_id=None):
        with self.db() as conn:
            query = JOBS + " where j.user_id=%s"
            if job_id:
                return conn.execute(query + " and j.id=%s", (user, job_id)).fetchone()
            return conn.execute(query + " order by j.created_at desc limit 30", (user,)).fetchall()

    @contextmanager
    def lock(self, key):
        with self.db() as conn:
            locked = conn.execute(
                'select pg_try_advisory_lock(hashtextextended(%s,42)) as ok', (str(key),)
            ).fetchone()['ok']
            conn.commit()
            yield locked
            # Closing this connection releases the session lock.

    def control(self, user, job, action):
        with self.db() as conn:
            row = conn.execute("""
                select status from private.telegram_download_jobs where id=%s and user_id=%s for update
            """, (job, user)).fetchone()
            if not row:
                return False
            status = row['status']
            if action == 'pause' and status in ('running','queued'):
                conn.execute("update private.telegram_download_jobs set status='paused' where id=%s", (job,))
            elif (action == 'resume' and status in ('paused','failed')) or (
                action == 'retry' and status in ('completed','failed')
            ):
                if action == 'retry':
                    conn.execute("""
                        update private.telegram_download_items set status='pending',attempts=0,error=null
                        where job_id=%s and status='failed'
                    """, (job,))
                try:
                    conn.execute("""
                        update private.telegram_download_jobs set status='queued',error=null,next_run=now(),
                            failures=0,finished_at=null,active_bytes=0,current_file=null where id=%s
                    """, (job,))
                except psycopg.errors.UniqueViolation:
                    raise ValueError('Conclua ou retome a outra operação antes de iniciar esta.') from None
            return True
