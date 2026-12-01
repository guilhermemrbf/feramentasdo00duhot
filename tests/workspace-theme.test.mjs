import assert from "node:assert/strict";
import test from "node:test";

import {
  nextWorkspaceTheme,
  readWorkspaceTheme,
  saveWorkspaceTheme,
} from "../src/lib/workspace-theme.ts";

test("o tema escuro é o padrão e valores antigos inválidos são ignorados", () => {
  assert.equal(readWorkspaceTheme({}), "dark");
  assert.equal(readWorkspaceTheme({ localStorage: { getItem: () => "system" } }), "dark");
});

test("o tema alterna e a nova preferência pode ser restaurada", () => {
  const values = new Map();
  const browser = {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    },
  };
  saveWorkspaceTheme(browser, nextWorkspaceTheme(readWorkspaceTheme(browser)));
  assert.equal(readWorkspaceTheme(browser), "light");
  saveWorkspaceTheme(browser, nextWorkspaceTheme(readWorkspaceTheme(browser)));
  assert.equal(readWorkspaceTheme(browser), "dark");
});

test("bloqueio de armazenamento não impede a alternância na sessão", () => {
  const browser = {
    get localStorage() {
      throw new Error("Browser storage disabled");
    },
  };
  assert.equal(readWorkspaceTheme(browser), "dark");
  assert.doesNotThrow(() => saveWorkspaceTheme(browser, "light"));
});
