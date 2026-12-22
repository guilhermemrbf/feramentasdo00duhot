import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { build } from "esbuild";
import { createClient } from "@supabase/supabase-js";
const token = randomUUID(),
  secret = randomUUID(),
  worker = randomUUID();
const queue = [],
  sub = {
    id: randomUUID(),
    subscription_token: token,
    status: "active",
    payment_status: "em_dia",
    next_charge_at: "2026-01-01T12:00:00Z",
  };
let provider,
  fail = false;
let throttle = null,
  calls = 0,
  limited = false;
const reply = (x) => Response.json(x);
const mock = async (input, options = {}) => {
  const u = new URL(input),
    path = u.pathname,
    method = options.method || "GET";
  if (u.hostname === "api.syncpayments.com.br") {
    if (path.endsWith("/auth-token")) return reply({ access_token: "fixture" });
    if (path.endsWith("/subscriptions") && method === "GET") {
      calls++;
      if (limited) return new Response("{}", { status: 429, headers: { "Retry-After": "900" } });
      return fail
        ? new Response("{}", { status: 503 })
        : reply({
            data: [{ ...provider, token: randomUUID(), payment_status: "bloqueado" }, provider],
            meta: { last_page: 1 },
          });
    }
    if (path.endsWith("/subscriptions/" + token) && method === "GET")
      return fail ? new Response("{}", { status: 503 }) : reply({ data: provider });
    throw Error("unexpected provider route");
  }
  assert.equal(u.hostname, "db.invalid");
  const body = options.body ? JSON.parse(options.body) : {};
  if (path.endsWith("/syncpay_worker_secret")) return reply(worker);
  if (path.endsWith("/syncpay_worker_state") && u.searchParams.get("name") === "eq.subscriptions")
    return reply(throttle ? [throttle] : []);
  if (path.endsWith("/syncpay_worker_state") && body.name === "subscriptions") {
    throttle = body;
    return reply([body]);
  }
  if (path.endsWith("/syncpay_worker_state"))
    return reply(method === "GET" ? [{ name: "register" }] : [{ name: "tick" }]);
  if (path.endsWith("/syncpay_webhooks")) return reply([{ signing_secret: secret }]);
  if (path.endsWith("/syncpay_events")) {
    if (method === "POST" && !queue.some((e) => e.fingerprint === body.fingerprint))
      queue.push(body);
    if (method === "PATCH")
      for (const e of queue.filter((e) => !e.processed_at)) Object.assign(e, body);
    return reply(queue.filter((e) => !e.processed_at));
  }
  if (path.endsWith("/syncpay_subscriptions")) {
    if (method === "PATCH") Object.assign(sub, body);
    return reply(u.searchParams.has("billing_method") ? [] : [sub]);
  }
  throw Error("unexpected db route");
};
globalThis.fetch = mock;
globalThis.fakeAdmin = createClient("https://db.invalid", "fixture", {
  global: { fetch: mock },
  auth: { persistSession: false, autoRefreshToken: false },
});
process.env.SYNCPAY_CLIENT_ID = "fixture";
process.env.SYNCPAY_CLIENT_SECRET = secret;
const src = await build({
  entryPoints: ["src/lib/syncpay-webhooks.server.ts"],
  platform: "node",
  write: false,
  bundle: true,
  format: "cjs",
  plugins: [
    {
      name: "isolation",
      setup(b) {
        b.onResolve({ filter: /integrations\/supabase\/client.server/ }, () => ({
          path: "admin",
          namespace: "fake",
        }));
        b.onLoad({ filter: /.*/, namespace: "fake" }, () => ({
          contents: "export const supabaseAdmin=globalThis.fakeAdmin",
        }));
      },
    },
  ],
});
const { createRequire } = await import("node:module");
const mod = { exports: {} };
new Function("module", "exports", "require", src.outputFiles[0].text)(
  mod,
  mod.exports,
  createRequire(import.meta.url),
);
const send = (headers, body) =>
  mod.exports
    .handleSyncpayWebhook(
      new Request("https://app.invalid/api/webhooks/syncpay", { method: "POST", headers, body }),
    )
    .then((r) => r.status);
const tick = () => send({ Authorization: "Bearer " + worker });
async function event(name) {
  const body = JSON.stringify({ event_id: randomUUID(), data: { subscription_token: token } });
  const headers = { "X-Subscription-Event": name };
  assert.equal(await send(headers, body), 401);
  headers["X-Webhook-Signature"] =
    "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
  const n = queue.length;
  assert.equal(await send(headers, body), 204);
  assert.equal(await send(headers, body), 204);
  assert.equal(queue.length, n + 1);
}
provider = {
  token,
  status: "active",
  payment_status: "em_dia",
  next_charge_at: "2027-02-19T12:00:00Z",
};
await event("assinatura_renovada");
fail = true;
assert.equal(await tick(), 503);
assert.equal(queue[0].processed_at, undefined);
assert.match(sub.next_charge_at, /^2026/);
fail = false;
assert.equal(await tick(), 204);
assert.ok(queue[0].processed_at);
assert.match(sub.next_charge_at, /^2027-02-19/);
provider = { ...provider, status: "suspended", payment_status: "bloqueado" };
await event("assinatura_inadimplente");
assert.equal(await tick(), 204);
assert.equal(sub.payment_status, "bloqueado");
assert.ok(queue[1].processed_at);
console.log("OK: signed events, duplicates, failure, retry, renewal, delinquency");

await event("assinatura_reativada");
limited = true;
assert.equal(await tick(), 503);
assert.ok(Date.parse(throttle.available_at) > Date.now() + 895000);
const before = calls;
assert.equal(await tick(), 204);
assert.equal(calls, before);
assert.equal(queue.at(-1).processed_at, undefined);
limited = false;
throttle.available_at = new Date(0).toISOString();
provider = { ...provider, status: "active", payment_status: "em_dia" };
assert.equal(await tick(), 204);
assert.equal(sub.payment_status, "em_dia");
assert.ok(queue.at(-1).processed_at);
assert.equal(throttle.provider_error, null);
console.log("OK: 429, Retry-After, retained event and recovery");
