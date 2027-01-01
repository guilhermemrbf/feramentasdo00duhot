import { calendarDateInZone, zonedDateTimeToIso } from "./scheduling.ts";
import { maxDailyReels } from "./postkit-reel-batch.ts";

type Slot = {
  accountId: string;
  accountName: string;
  scheduledAt: string;
  time: string;
  date: string;
  id: string;
};
type Existing = {
  instagram_account_id: string;
  scheduled_at: string | null;
  status: string;
  idempotency_key: string;
};

export function reviewDailyLimit<T extends Slot>(
  queue: T[],
  existing: Existing[],
  zone: string,
  interval: number,
) {
  const days = new Map<
    string,
    { published: number; pending: number; review: number; times: number[] }
  >();
  const format = new Intl.DateTimeFormat("pt-BR", { timeZone: zone, dateStyle: "short" });
  const used = new Set<string>();
  for (const row of existing) {
    if (
      !row.scheduled_at ||
      !["scheduled", "processing", "needs_review", "published"].includes(row.status)
    )
      continue;
    used.add(row.idempotency_key);
    const key = row.instagram_account_id + ":" + format.format(new Date(row.scheduled_at));
    const day = days.get(key) ?? { published: 0, pending: 0, review: 0, times: [] as number[] };
    if (row.status === "published") day.published++;
    else if (row.status === "needs_review") day.review++;
    else day.pending++;
    day.times.push(Date.parse(row.scheduled_at));
    days.set(key, day);
  }
  // A retry of a previously accepted request must not create a second copy.
  if (queue.some((p) => used.has(p.id))) return null;
  const groups = new Map<string, T[]>();
  for (const item of queue) {
    const key = item.accountId + ":" + item.date;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }
  const messages: string[] = [];
  const shifted = new Map<string, number>();
  const last = new Map<string, number>();
  const proposed: T[] = [];
  let available = true;
  const gap = Math.max(1, interval || 1) * 60000;
  for (const [key, group] of groups) {
    const item = group[0];
    const day = days.get(key);
    const requested = group.length;
    const conflict = (day?.times.length ?? 0) + requested > maxDailyReels;
    if (conflict && day) {
      messages.push(
        `@${item.accountName} em ${item.date} — publicados: ${day.published}, na fila ou em processamento: ${day.pending}, em revisão: ${day.review}. Vagas livres: ${Math.max(0, maxDailyReels - day.times.length)} de ${maxDailyReels}. Neste lote: ${requested}.`,
      );
    }
    if (!available) continue;
    let offset = shifted.get(item.accountId) ?? 0;
    if (!conflict && !offset) {
      proposed.push(...group);
      last.set(item.accountId, Date.parse(group[group.length - 1].scheduledAt));
      continue;
    }
    // Keep each day's slots together, without shifting a different account.
    for (; offset <= 31; offset++) {
      const date = calendarDateInZone(zone, offset, new Date(item.scheduledAt));
      let moved: T[];
      try {
        moved = group.map((slot) => {
          const scheduledAt = zonedDateTimeToIso(date, slot.time, zone);
          return { ...slot, scheduledAt, date: format.format(new Date(scheduledAt)) };
        });
      } catch {
        continue;
      }
      const target = days.get(item.accountId + ":" + moved[0].date);
      if (
        (target?.times.length ?? 0) + requested > maxDailyReels ||
        moved.some((slot, i) => {
          const ms = Date.parse(slot.scheduledAt);
          const previous = i ? Date.parse(moved[i - 1].scheduledAt) : last.get(item.accountId);
          return (
            (previous !== undefined && ms - previous < gap) ||
            target?.times.some((t) => Math.abs(t - ms) < gap)
          );
        })
      )
        continue;
      proposed.push(...moved);
      shifted.set(item.accountId, offset);
      last.set(item.accountId, Date.parse(moved[moved.length - 1].scheduledAt));
      break;
    }
    if (offset > 31) available = false;
  }
  return messages.length ? { messages, proposed: available ? proposed : null } : null;
}
