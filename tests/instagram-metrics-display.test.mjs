import assert from "node:assert/strict";
import { test } from "node:test";
import { instagramHealthCopy, summarizeInstagramProfiles } from "../src/lib/instagram-metrics-display.ts";

test("resultados somam e classificam métricas conhecidas das contas conectadas", () => {
  const all = [
    { username: "primeira", connection_status: "connected", followers: 15, reel_views: null },
    { username: "segunda", connection_status: "connected", followers: 10, reel_views: 205 },
    { username: "terceira", connection_status: "connected", followers: null, reel_views: 0 },
    { username: "antiga", connection_status: "revoked", followers: 500, reel_views: 900 },
  ];
  const summary = summarizeInstagramProfiles(all);
  assert.equal(summary.followers.total, 25);
  assert.equal(summary.followers.leader?.username, "primeira");
  assert.equal(summary.reel_views.total, 205);
  assert.equal(summary.reel_views.leader?.username, "segunda");
  assert.equal(summary.reel_views.measured, 2);
  assert.equal(summary.connected, 3);
  assert.equal(summarizeInstagramProfiles(all.slice(0, 1)).reel_views.total, null);
  assert.equal(summarizeInstagramProfiles(all.slice(2, 3)).reel_views.total, 0);
});

test("estados exigem evidência antes de anunciar suspensão ou restrição", () => {
  assert.equal(instagramHealthCopy("temporary").label, "Atualização pendente");
  assert.equal(instagramHealthCopy("rate_limited").label, "Limite de requisições");
  assert.equal(instagramHealthCopy("unknown").label, "Aguardando verificação");
  assert.equal(instagramHealthCopy("account_suspended_confirmed").label, "Suspensão confirmada");
});

test("autorizações podem ser renovadas sem confundir uma falha de rede com desconexão", () => {
  assert.equal(instagramHealthCopy("token_expired").reconnect, true);
  assert.equal(instagramHealthCopy("permission").reconnect, true);
  assert.equal(instagramHealthCopy("temporary").reconnect, false);
  assert.equal(instagramHealthCopy("disconnected").reconnect, false);
});
