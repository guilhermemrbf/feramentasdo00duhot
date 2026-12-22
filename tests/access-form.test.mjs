import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";

async function loadForm(auth) {
  const messages = [];
  const { outputFiles } = await build({
    entryPoints: ["src/components/access/AccessForm.tsx"],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    jsx: "automatic",
    packages: "external",
    plugins: [
      {
        name: "isolated-access-form",
        setup(builder) {
          const stubs = {
            react: "export const useEffect = () => {}; export const useState = runtime.useState;",
            "motion/react": "export const motion = {}; export const useReducedMotion = () => true;",
            "@/integrations/supabase/client": "export const supabase = { auth: runtime.auth };",
            "@/lib/social-sign-in":
              "export const useLoginProviders = () => []; export const providerNames = {}; export const signInWithProvider = () => {};",
            "./PlatformAccessProvider":
              "export const usePlatformAccess = () => ({ isLoading: false });",
          };
          builder.onResolve({ filter: /.*/ }, ({ path }) =>
            Object.hasOwn(stubs, path) ? { path, namespace: "access-stub" } : undefined,
          );
          builder.onLoad({ filter: /.*/, namespace: "access-stub" }, ({ path }) => ({
            contents: stubs[path],
          }));
        },
      },
    ],
  });
  const module = { exports: {} };
  class EmailInput {
    value = " pessoa@example.test ";
    reportValidity() {
      return true;
    }
  }
  new Function(
    "require",
    "module",
    "runtime",
    "window",
    "FormData",
    "HTMLInputElement",
    outputFiles[0].text,
  )(
    createRequire(import.meta.url),
    module,
    { auth, useState: (initial) => [initial, (value) => value?.text && messages.push(value)] },
    { location: { origin: "https://mousefy.example.test" } },
    class {
      get(name) {
        return { email: new EmailInput().value, name: "Pessoa", password: "senha-ficticia" }[name];
      }
    },
    EmailInput,
  );
  function controls(selectedMode, invitation = false) {
    const panel = module.exports.AccessForm({ selectedMode, invitation });
    return panel.props.children.find((child) => child?.type === "form").props;
  }
  return { controls, messages, email: new EmailInput() };
}

test("access links use the correct return URL and keep the same response for unknown addresses", async () => {
  const calls = [];
  let error = null;
  const { controls, messages } = await loadForm({
    signInWithOtp: async (options) => {
      calls.push(options);
      return { error };
    },
  });
  await controls("email").onSubmit({ preventDefault() {} });
  error = { code: "otp_disabled" };
  await controls("email", true).onSubmit({ preventDefault() {} });
  assert.deepEqual(
    calls,
    ["", "convite"].map((path) => ({
      email: "pessoa@example.test",
      options: { emailRedirectTo: `https://mousefy.example.test/${path}`, shouldCreateUser: false },
    })),
  );
  assert.deepEqual(messages[0], messages[1]);
  assert.match(messages[0].text, /mesmo navegador/);
});

test("password errors point to Google and reset, which returns to the recovery page without revealing the account", async () => {
  const calls = [];
  let error = null;
  const { controls, messages, email } = await loadForm({
    signInWithPassword: async () => ({ error: { code: "invalid_credentials" } }),
    resetPasswordForEmail: async (...args) => {
      calls.push(args);
      return { error };
    },
  });
  const form = controls("password", true);
  await form.onSubmit({ preventDefault() {} });
  assert.match(messages[0].text, /Continuar com Google.*Esqueci a senha/);
  const reset = form.children.find((child) => child?.props?.children === "Esqueci a senha");
  const event = { currentTarget: { form: { elements: { namedItem: () => email } } } };
  reset.props.onClick(event);
  await Promise.resolve();
  error = { code: "user_not_found" };
  reset.props.onClick(event);
  await Promise.resolve();
  assert.deepEqual(
    calls,
    Array(2).fill(["pessoa@example.test", { redirectTo: "https://mousefy.example.test/" }]),
  );
  assert.deepEqual(messages[1], messages[2]);
  assert.match(messages[1].text, /mesmo navegador/);
});
