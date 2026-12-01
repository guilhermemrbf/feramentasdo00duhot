import assert from "node:assert/strict";
import { test } from "node:test";
import { instagramHealthCopy } from "../src/lib/instagram-metrics-display.ts";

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
