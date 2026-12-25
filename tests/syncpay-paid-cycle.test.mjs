import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { createClient } from "@supabase/supabase-js";

const token = "fixture-subscription";
const row = {
  status: "active",
  payment_status: "pendente",
  next_charge_at: "2026-02-01T09:00:00Z",
  cycle_reconcile_pending: true,
  confirmed_cycle_number: 1,
  confirmed_cycle_paid_at: "2026-01-01T09:00:00Z",
};
const state = {
  token,
  status: "active",
  payment_status: "pendente",
  next_charge_at: row.next_charge_at,
};
let charges = [];
let requests = 0;
let failCharges = false;

async function fetchFixture(input, options = {}) {
  const url = new URL(input);
  if (url.hostname === "api.syncpayments.com.br") {
    if (url.pathname.endsWith("/auth-token")) return Response.json({ access_token: "fixture" });
    if (url.pathname.endsWith("/charges")) {
      requests++;
      return failCharges
        ? Response.json({}, { status: 503 })
        : Response.json({ data: charges, meta: { last_page: 1 } });
    }
    assert.ok(url.pathname.endsWith("/subscriptions/" + token));
    return Response.json({ data: state });
  }
  assert.equal(url.hostname, "db.invalid");
  if (url.searchParams.has("billing_method")) return Response.json([]);
  if (options.method !== "PATCH") return Response.json(row);
  const body = JSON.parse(options.body);
  if (Object.hasOwn(body, "confirmed_cycle_number")) {
    assert.equal(url.searchParams.get("checked_at"), "eq." + row.checked_at);
    assert.ok(
      url.searchParams
        .get("or")
        .includes("confirmed_cycle_number.lt." + body.confirmed_cycle_number),
    );
    if (body.confirmed_cycle_number <= row.confirmed_cycle_number) return Response.json([]);
  }
  Object.assign(row, body);
  return Response.json([]);
}

globalThis.fetch = fetchFixture;
globalThis.fakeAdmin = createClient("https://db.invalid", "fixture", {
  global: { fetch: fetchFixture },
  auth: { persistSession: false, autoRefreshToken: false },
});
process.env.SYNCPAY_CLIENT_ID = "fixture";
process.env.SYNCPAY_CLIENT_SECRET = "fixture";
const bundle = await build({
  entryPoints: ["src/lib/syncpay-subscriptions.server.ts"],
  platform: "node",
  write: false,
  bundle: true,
  format: "cjs",
  plugins: [
    {
      name: "isolation",
      setup(builder) {
        builder.onResolve({ filter: /integrations\/supabase\/client.server/ }, () => ({
          path: "admin",
          namespace: "fixture",
        }));
        builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: "export const supabaseAdmin = globalThis.fakeAdmin",
        }));
      },
    },
  ],
});
const mod = { exports: {} };
new Function("module", "exports", "require", bundle.outputFiles[0].text)(
  mod,
  mod.exports,
  createRequire(import.meta.url),
);
const reconcile = () => mod.exports.reconcile(token);

await reconcile();
assert.equal(requests, 0);
state.payment_status = "em_dia";
state.next_charge_at = "2026-03-01T09:00:00Z";
failCharges = true;
await reconcile();
assert.equal(row.payment_status, "em_dia");
assert.equal(row.confirmed_cycle_number, 1);
assert.equal(row.cycle_reconcile_pending, true);

failCharges = false;
charges = [
  { cycle_number: 3, status: "pending", paid_at: "2026-03-01T09:00:00Z" },
  { cycle_number: 2, status: "paid", paid_at: "2026-02-01 06:00:00" },
  { cycle_number: 1, status: "paid", paid_at: "2026-01-01T09:00:00Z" },
  { cycle_number: 4, status: "paid", paid_at: null },
];
await reconcile();
assert.equal(row.confirmed_cycle_number, 2);
assert.equal(row.confirmed_cycle_paid_at, "2026-02-01T09:00:00.000Z");
assert.equal(row.cycle_reconcile_pending, false);
await reconcile();
assert.equal(requests, 2);

state.next_charge_at = "2026-04-01T09:00:00Z";
charges = [{ cycle_number: 1, status: "paid", paid_at: "2026-01-01T09:00:00Z" }];
await reconcile();
assert.equal(row.confirmed_cycle_number, 2);
assert.equal(row.cycle_reconcile_pending, true);
console.log("SyncPay paid cycle reconciliation passed");
