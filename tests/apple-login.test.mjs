import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

async function loadLogin(flag) {
  const { outputFiles } = await build({
    stdin: {
      contents: `export { AccessForm } from "./src/components/access/AccessForm.tsx";
                 export { signInWithProvider } from "./src/lib/social-sign-in.ts";
                 export { supabase } from "./src/integrations/supabase/client.ts";`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    packages: "external",
    define: {
      "import.meta.env": JSON.stringify({
        VITE_APPLE_LOGIN_ENABLED: flag,
        VITE_SUPABASE_URL: "https://test.invalid",
        VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      }),
    },
    plugins: [
      {
        name: "anonymous-session",
        setup(builder) {
          builder.onResolve({ filter: /PlatformAccessProvider$/ }, () => ({
            path: "access",
            namespace: "stub",
          }));
          builder.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
            contents: "export const usePlatformAccess = () => ({ isLoading: false })",
          }));
        },
      },
    ],
  });
  const mod = { exports: {} };
  new Function("require", "module", outputFiles[0].text)(createRequire(import.meta.url), mod);
  return mod.exports;
}

test("Google remains available and Apple requires explicit opt-in", async () => {
  for (const flag of [undefined, "false", "1", "true"]) {
    const { AccessForm } = await loadLogin(flag);
    const html = renderToStaticMarkup(createElement(AccessForm));
    assert.match(html, /Continuar com Google/);
    assert.equal(html.includes("Continuar com Apple"), flag === "true");
  }
});

test("OAuth preserves the selected provider and return URL, and surfaces errors", async (t) => {
  const { supabase, signInWithProvider } = await loadLogin("true");
  const redirectTo = "https://mousefy.invalid/instagram-intelligence?modo=revisao";
  const oauth = t.mock.method(supabase.auth, "signInWithOAuth", async () => ({ error: null }));
  for (const provider of ["apple", "google"]) {
    await signInWithProvider(provider, redirectTo);
    assert.deepEqual(oauth.mock.calls.at(-1).arguments, [{ provider, options: { redirectTo } }]);
  }
  oauth.mock.mockImplementation(async () => ({ error: new Error("OAuth unavailable") }));
  await assert.rejects(signInWithProvider("apple", redirectTo), /OAuth unavailable/);
});

test("disabled Apple sign-in cannot start OAuth", async () => {
  const { signInWithProvider } = await loadLogin("false");
  await assert.rejects(
    signInWithProvider("apple", "https://mousefy.invalid/convite"),
    /indisponível/,
  );
});
