import { buildReceipt, parseBatch } from "./core.mjs";

export function scopeKey({ workspaceId, accountId }) {
  return JSON.stringify([workspaceId, accountId]);
}

function sameItem(previous, next) {
  return Object.keys(next).every((key) => key === "status" || previous[key] === next[key]);
}

export function acceptBatch(previous, payload, now = Date.now()) {
  const next = parseBatch(JSON.stringify(payload), now);
  if (!previous) return next;
  if (scopeKey(previous) !== scopeKey(next) || previous.username !== next.username)
    throw new Error("Confira a conta antes de reenviar o lote.");

  const retained = previous.items.filter((item) => item.status !== "pending");
  const confirmed = new Map(retained.map((item) => [item.id, item]));
  const pending = [];
  for (const item of next.items) {
    const existing = confirmed.get(item.id);
    if (existing && !sameItem(existing, item))
      throw new Error(
        "Este Story já foi confirmado. Confira o agendamento na Meta antes de alterar.",
      );
    if (!existing) pending.push(item);
  }
  const items = [...retained, ...pending].sort((a, b) =>
    a.scheduledAt.localeCompare(b.scheduledAt),
  );
  if (new Set(items.map((item) => item.scheduledAt)).size !== items.length)
    throw new Error("Já existe um Story confirmado neste horário. Confira o Business Suite.");
  if (items.length > 180)
    throw new Error(
      "O perfil atingiu o limite de registros locais. Sincronize e limpe o lote concluído.",
    );
  return { ...next, items };
}

export function receiptFor(batch, username) {
  if (
    !batch ||
    batch.username !== username ||
    !batch.items.some((item) => item.status !== "pending")
  )
    return [];
  const receipt = buildReceipt(batch);
  return receipt.items.map((item) => ({ ...receipt, items: [item] }));
}
