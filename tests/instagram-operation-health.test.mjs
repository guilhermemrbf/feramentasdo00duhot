import assert from "node:assert/strict";
import test from "node:test";
import {
  instagramOperationSummary,
  explainInstagramAlert,
} from "../src/lib/instagram-operation-health.ts";

test("separa perfis observados dos ainda não verificados", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  const result = instagramOperationSummary(
    [
      { health: "connected", last_profile_at: "2026-12-01T11:00:00Z" },
      { health: "permission" },
      { health: "revoked" },
      { health: "pending" },
      { health: "connected", last_profile_at: "2026-11-28T11:00:00Z" },
    ],
    now,
  );
  assert.deepEqual(result, {
    operational: 1,
    attention: 1,
    interrupted: 1,
    unchecked: 2,
    checked: 3,
    percent: 33,
  });
  assert.equal(instagramOperationSummary([{ health: "pending" }], now).percent, null);
  assert.equal(instagramOperationSummary([], now).percent, null);
});

test("diferencia permissão, limite, suspensão confirmada e falha de publicação", () => {
  assert.match(explainInstagramAlert("permission").reason, /permissão.*métricas/i);
  assert.match(explainInstagramAlert("rate_limited").reason, /consultas/i);
  assert.equal(explainInstagramAlert("account_suspended_confirmed").group, "interrupted");
  assert.equal(explainInstagramAlert("account_unavailable").group, "attention");
  assert.equal(explainInstagramAlert("publication_failure").label, "Falha de publicação");
  assert.equal(explainInstagramAlert("unknown").group, "unchecked");
});
