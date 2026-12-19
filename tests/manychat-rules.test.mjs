import test from "node:test";
import assert from "node:assert/strict";
import {
  canEditManychat,
  manychatAccounts,
  matchesManychatKeyword,
  safeManychatLink,
} from "../src/lib/manychat-rules.ts";
import { findTool } from "../src/lib/tool-catalog.ts";

test("Mousefy Direct aparece no catálogo compartilhado e usa rota própria", () => {
  assert.equal(findTool("/manychat")?.name, "Mousefy Direct");
  assert.equal(findTool("/automacao-instagram")?.id, "social");
});

test("regras são editáveis apenas por gestores e editores do espaço", () => {
  for (const role of ["owner", "admin", "editor"]) assert.ok(canEditManychat(role));
  for (const role of ["viewer", "", "global_admin"]) assert.ok(!canEditManychat(role));
});

test("normaliza a palavra-chave sem aceitar correspondências parciais", () => {
  assert.equal(matchesManychatKeyword("  TESTE  ", "teste"), true);
  assert.equal(matchesManychatKeyword("meuTESTE", "teste"), false);
});

test("link da regra exige HTTPS público e não aceita credenciais na URL", () => {
  assert.equal(safeManychatLink("https://example.com/oferta"), "https://example.com/oferta");
  for (const url of [
    "https://me:senha@example.com",
    "http://example.com",
    "https://localhost:8080",
    "https://127.0.0.1",
    "https://[::1]",
  ])
    assert.equal(safeManychatLink(url), null);
});

test("Mousefy Direct troca de perfil, ignora desconectados e limpa a seleção sem contas", () => {
  const a = { id: "a", connection_status: "connected" };
  const b = { id: "b", connection_status: "connected" };
  const old = { id: "old", connection_status: "disconnected" };
  const rows = [old, a, b, { id: "pending", connection_status: "pending" }];
  assert.deepEqual(manychatAccounts(rows, "old"), { accounts: [a, b], selectedAccount: a });
  assert.equal(manychatAccounts(rows, "b").selectedAccount, b);
  assert.equal(manychatAccounts([old, a], "b").selectedAccount, a);
  assert.deepEqual(manychatAccounts([old], "old"), { accounts: [], selectedAccount: undefined });
});
