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
                 export { isAppleLoginAvailable, signInWithProvider } from "./src/lib/social-sign-in.ts";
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

test("Google renders immediately before client provider detection", async () => {
  for (const flag of [undefined, "false", "true"]) {
    const { AccessForm } = await loadLogin(flag);
    const html = renderToStaticMarkup(createElement(AccessForm));
    assert.match(html, /Continuar com Google/);
    assert.doesNotMatch(html, /Continuar com Apple/);
  }
});

test("Apple availability is automatically detected and requests are shared", async (t) => {
  const fetchSettings = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ external: { apple: true } }),
  );
  const { isAppleLoginAvailable } = await loadLogin(undefined);
  assert.deepEqual(await Promise.all([isAppleLoginAvailable(), isAppleLoginAvailable()]), [
    true,
    true,
  ]);
  assert.equal(fetchSettings.mock.callCount(), 1);
  const [url, options] = fetchSettings.mock.calls[0].arguments;
  assert.equal(url, "https://test.invalid/auth/v1/settings");
  assert.deepEqual(options.headers, { apikey: "sb_publishable_test" });
  assert.equal(options.cache, "no-store");
  assert.ok(options.signal instanceof AbortSignal);
});

test("Only explicitly confirmed Apple availability is accepted", async (t) => {
  const fetchSettings = t.mock.method(globalThis, "fetch");
  for (const settings of [{ external: { apple: false } }, { external: { apple: "true" } }, {}]) {
    fetchSettings.mock.mockImplementation(async () => Response.json(settings));
    const { isAppleLoginAvailable } = await loadLogin("true");
    assert.equal(await isAppleLoginAvailable(), false);
  }
});

test("Failed settings detection falls back safely and can retry", async (t) => {
  const fetchSettings = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("", { status: 503 }),
  );
  const { isAppleLoginAvailable } = await loadLogin(undefined);
  assert.equal(await isAppleLoginAvailable(), false);
  fetchSettings.mock.mockImplementation(async () => {
    throw new Error("Offline");
  });
  assert.equal(await isAppleLoginAvailable(), false);
  fetchSettings.mock.mockImplementation(async () => Response.json({ external: { apple: true } }));
  assert.equal(await isAppleLoginAvailable(), true);
});

test("OAuth preserves the provider and return URL, and surfaces errors", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ external: { apple: true } }));
  const { supabase, signInWithProvider } = await loadLogin(undefined);
  const redirectTo = "https://mousefy.invalid/instagram-intelligence?modo=revisao";
  const oauth = t.mock.method(supabase.auth, "signInWithOAuth", async () => ({ error: null }));
  for (const provider of ["apple", "google"]) {
    await signInWithProvider(provider, redirectTo);
    assert.deepEqual(oauth.mock.calls.at(-1).arguments, [{ provider, options: { redirectTo } }]);
  }
  oauth.mock.mockImplementation(async () => ({ error: new Error("OAuth unavailable") }));
  await assert.rejects(signInWithProvider("apple", redirectTo), /OAuth unavailable/);
});

test("Explicit false disables Apple and Google still works without settings", async (t) => {
  const fetchSettings = t.mock.method(globalThis, "fetch");
  const { supabase, isAppleLoginAvailable, signInWithProvider } = await loadLogin("false");
  const oauth = t.mock.method(supabase.auth, "signInWithOAuth", async () => ({ error: null }));
  assert.equal(await isAppleLoginAvailable(), false);
  await assert.rejects(
    signInWithProvider("apple", "https://mousefy.invalid/convite"),
    /indisponível/,
  );
  await signInWithProvider("google", "https://mousefy.invalid/convite");
  assert.equal(fetchSettings.mock.callCount(), 0);
  assert.equal(oauth.mock.callCount(), 1);
});

test("A stale Apple button cannot start OAuth when settings stop confirming availability", async (t) => {
  const fetchSettings = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ external: { apple: true } }),
  );
  const { supabase, isAppleLoginAvailable, signInWithProvider } = await loadLogin(undefined);
  const oauth = t.mock.method(supabase.auth, "signInWithOAuth", async () => ({ error: null }));
  assert.equal(await isAppleLoginAvailable(), true);

  fetchSettings.mock.mockImplementation(async () => new Response("", { status: 504 }));
  const redirectTo = "https://mousefy.invalid/convite";
  await assert.rejects(signInWithProvider("apple", redirectTo), { code: "provider_disabled" });
  assert.equal(oauth.mock.callCount(), 0);

  await signInWithProvider("google", redirectTo);
  assert.equal(fetchSettings.mock.callCount(), 2);
  assert.equal(oauth.mock.callCount(), 1);
});
