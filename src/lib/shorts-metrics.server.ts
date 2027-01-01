type Metrics = { views: number | null; likes: number | null; comments: number | null };
const count = (value: unknown) =>
  typeof value === "string" && /^\d+$/.test(value) && Number.isSafeInteger(Number(value))
    ? Number(value)
    : null;
export function shortLink(id: string | null) {
  return id && /^[\w-]{11}$/.test(id) ? "https://www.youtube.com/shorts/" + id : null;
}

export async function shortsMetrics(
  rows: { external_account: string; remote_id: string | null; state: string }[],
  tokenFor: (account: string) => Promise<string>,
) {
  const groups = new Map<string, Set<string>>();
  const results = new Map<string, Metrics>();
  for (const row of rows) {
    if (row.state !== "published" || !row.remote_id || !shortLink(row.remote_id)) continue;
    const ids = groups.get(row.external_account) ?? new Set<string>();
    ids.add(row.remote_id);
    groups.set(row.external_account, ids);
  }
  const pending = groups.entries();
  const deadline = AbortSignal.timeout(4500);
  async function worker() {
    for (const [account, ids] of pending) {
      if (deadline.aborted) return;
      try {
        const token = await tokenFor(account);
        const list = [...ids];
        for (let i = 0; i < list.length && !deadline.aborted; i += 50) {
          const batch = list.slice(i, i + 50);
          const url = new URL("https://www.googleapis.com/youtube/v3/videos");
          url.searchParams.set("part", "statistics");
          url.searchParams.set("id", batch.join(","));
          const res = await fetch(url, {
            headers: { Authorization: "Bearer " + token },
            signal: deadline,
          });
          if (!res.ok) break;
          for (const item of (await res.json()).items ?? []) {
            if (!batch.includes(item.id)) continue;
            const stats = item.statistics;
            results.set(account + ":" + item.id, {
              views: count(stats?.viewCount),
              likes: count(stats?.likeCount),
              comments: count(stats?.commentCount),
            });
          }
        }
      } catch {
        /* One unavailable channel must not hide the queue. */
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, groups.size) }, worker));
  return results;
}
