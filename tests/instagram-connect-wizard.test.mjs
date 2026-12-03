import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const wizard = readFileSync("src/components/postkit/InstagramConnectWizard.tsx", "utf8");
const route = readFileSync("src/routes/automacao-instagram.tsx", "utf8");

test("connection wizard guides through Meta roles, tester invite and the official login", () => {
  assert.match(
    wizard,
    /https:\/\/developers\.facebook\.com\/apps\/2201393490722211\/roles\/roles\/\?business_id=1498873732174939/,
  );
  assert.match(wizard, /https:\/\/www\.instagram\.com\/accounts\/manage_access\//);
  for (const label of [
    "Entrar no Instagram",
    "Já entrei com a conta certa",
    "Abrir configuração de conta profissional",
    "Meu perfil já é profissional · continuar",
    "Abriu em outra conta?",
    "Trocar de conta",
    "Entrar em uma conta existente",
    "Abrir configuração da Meta",
    "Abrir convites do Instagram",
    "Convite aceito · continuar conexão",
  ]) {
    assert.ok(wizard.includes(label), label);
  }
  assert.ok(
    !/OAuth|redirect_uri|access token|App ID|callback/i.test(wizard.replace(/\/\/.*$/gm, "")),
  );
});

test("new profiles confirm Instagram sign-in before Meta setup, invite and connection", () => {
  assert.match(wizard, /INSTAGRAM_SIGN_IN_URL\s*=\s*"https:\/\/www\.instagram\.com\/accounts\/login\/\?force_authentication=1";/);
  const start = wizard.indexOf("if (step === 0)");
  const first = wizard.indexOf("{step === 1 &&");
  const professional = wizard.indexOf('{step === "professional" &&');
  const second = wizard.indexOf("{step === 2 &&");
  const third = wizard.indexOf("{step === 3 &&");
  const fourth = wizard.indexOf("{step === 4 &&");
  assert.ok(start >= 0 && start < first && first < professional && professional < second && second < third && third < fourth);
  assert.match(wizard.slice(start, first), /href=\{INSTAGRAM_SIGN_IN_URL\}[\s\S]*Conectar Instagram/);
  assert.match(wizard.slice(first, professional), /INSTAGRAM_SIGN_IN_URL[\s\S]*setStep\("professional"\)/);
  assert.doesNotMatch(wizard.slice(first, professional), /setStep\(2\)/);
  assert.match(wizard.slice(professional, second), /INSTAGRAM_PROFESSIONAL_SETUP_URL[\s\S]*setStep\(2\)/);
  assert.match(wizard.slice(second, third), /rolesUrl[\s\S]*setStep\(3\)/);
  assert.match(wizard.slice(third, fourth), /INSTAGRAM_TESTER_INVITES_URL[\s\S]*setStep\(4\)/);
  assert.match(wizard.slice(fourth), /\{children\}/);
});

test("connect tab uses the operation app in the guide and keeps the official login", () => {
  const block = route.slice(
    route.indexOf("<InstagramConnectWizard"),
    route.indexOf("</InstagramConnectWizard>"),
  );
  assert.ok(block.includes('connectInstagram("instagram_unified_login")'));
  assert.ok(block.includes('appId={app.mode === "own" ? app.appId : undefined}'));
  assert.ok(wizard.includes("encodeURIComponent(appId)"));
  assert.ok(wizard.includes("Tutorial: como conectar outra conta"));
  assert.ok(route.includes("resetInstagramConnectWizard(workspace.id, 1)"));
  assert.match(route, /if \(added\) \{\s*resetInstagramConnectWizard\(workspace.id\)/);
});
