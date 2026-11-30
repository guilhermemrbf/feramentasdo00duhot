import { createHmac, timingSafeEqual } from "node:crypto";
import type { MetaAdAccount } from "./meta-ads";

const handoffSeconds = 600;
const handoffFormat = /^(\d{10})\.([A-Za-z0-9_-]{43})$/;

const sign = (key: Buffer, owner: string, expiry: number) =>
  createHmac("sha256", key).update(`mousefy-meta-handoff:${owner}:${expiry}`).digest();

export function metaHandoff(key: Buffer, owner: string, now = Date.now()) {
  const expiry = Math.floor(now / 1000) + handoffSeconds;
  return `${expiry}.${sign(key, owner, expiry).toString("base64url")}`;
}

export function validMetaHandoff(key: Buffer, owner: string, link: string, now = Date.now()) {
  const match = handoffFormat.exec(link);
  if (!match) return false;
  const expiry = Number(match[1]);
  const remaining = expiry - Math.floor(now / 1000);
  const expected = sign(key, owner, expiry).toString("base64url");
  return (
    remaining > 0 &&
    remaining <= handoffSeconds &&
    timingSafeEqual(Buffer.from(match[2]), Buffer.from(expected))
  );
}

export function mergeMetaAccounts(
  profiles: readonly { accounts: MetaAdAccount[] }[],
  enabledIds: readonly string[],
) {
  const enabled = new Set(enabledIds);
  const unique = new Map<string, MetaAdAccount>();
  for (const { accounts } of profiles) {
    for (const account of accounts) {
      if (account.active && enabled.has(account.id)) unique.set(account.id, account);
    }
  }
  return [...unique.values()];
}
