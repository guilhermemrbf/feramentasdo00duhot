import test from "node:test";
import assert from "node:assert/strict";
import {
  INSTAGRAM_PROFESSIONAL_SETUP_URL,
  INSTAGRAM_PREPARATION_LOGIN_URL,
  readInstagramConnectStep,
  writeInstagramConnectStep,
} from "../src/lib/instagram-connect-steps.ts";

test("a preparação abre o login oficial com destino fixo para a configuração profissional", () => {
  const login = new URL(INSTAGRAM_PREPARATION_LOGIN_URL);
  const setup = new URL(INSTAGRAM_PROFESSIONAL_SETUP_URL);
  assert.equal(login.origin, "https://www.instagram.com");
  assert.equal(login.pathname, "/accounts/login/");
  assert.equal(setup.origin, login.origin);
  assert.equal(setup.pathname, "/accounts/convert_to_professional_account/");
  assert.equal(login.searchParams.get("next"), setup.pathname);
  assert.deepEqual([...login.searchParams.keys()], ["next"]);
});

test("retoma a preparação e entrega o assistente aos convites no mesmo workspace", () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
  assert.equal(readInstagramConnectStep(storage, "a"), 0);
  writeInstagramConnectStep(storage, "a", 1);
  assert.equal(readInstagramConnectStep(storage, "a"), 1);
  assert.equal(readInstagramConnectStep(storage, "b"), 0);
  writeInstagramConnectStep(storage, "a", 2);
  assert.equal(readInstagramConnectStep(storage, "a"), 2);
  values.set("mousefy:instagram-connect-step:v2:a", "4");
  assert.equal(readInstagramConnectStep(storage, "a"), 4);
  values.set("mousefy:instagram-connect-step:v2:a", "finished");
  assert.equal(readInstagramConnectStep(storage, "a"), 0);
});

test("o assistente funciona quando a política do navegador bloqueia o armazenamento", () => {
  const storage = {
    getItem() { throw new Error("SecurityError"); },
    setItem() { throw new Error("SecurityError"); },
  };
  assert.equal(readInstagramConnectStep(storage, "a"), 0);
  assert.doesNotThrow(() => writeInstagramConnectStep(storage, "a", 1));
});
