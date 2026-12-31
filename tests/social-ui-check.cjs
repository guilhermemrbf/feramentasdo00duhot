const { chromium } = require(
  process.env.INTELLIGENCE_PG_TEST_DEPS + "/node_modules/playwright-core",
);
const esbuild = require("esbuild");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdtempSync, readFileSync, rmSync, rmdirSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

(async () => {
  let css = "";
  if (process.env.MOUSEFY_SHORTS_SCREENSHOTS) {
    const source = join(process.cwd(), "src");
    const { compile } = await import("@tailwindcss/node");
    const { Scanner } = require("@tailwindcss/oxide");
    const sheet = await compile(readFileSync(join(source, "styles.css"), "utf8"), { base:source, onDependency() {} });
    css = sheet.build(new Scanner({sources:[{base:source, pattern:"**/*.{ts,tsx}", negated:false}]}).scan());
  }
  const code = await esbuild.build({
    stdin: {
      contents: `
        import { createRoot } from "react-dom/client";
        import { useState } from "react";
        import { SocialWorkspace } from "./src/components/postkit/SocialWorkspace";
        function Fixture() {
          const [section, setSection] = useState(window.startSection || "schedule");
          return <SocialWorkspace workspaceId="fixture" section={section} onSection={setSection} provider={window.network} />;
        }
        createRoot(document.querySelector("main")).render(<Fixture />);
      `,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "fixtures",
        setup(builder) {
          builder.onResolve({ filter: /(?:social-(queue|oauth)|(?:tiktok|youtube)-drive)\.functions/ }, ({ path }) => ({
            path,
            namespace: "mock",
          }));
          builder.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
            contents: `
              const unexpected = () => { window.unexpectedSocialRequest = true; };
              export const listSocialConnections = async () => window.network === "tiktok" ? unexpected() : ({
                configured: { youtube: true },
                accounts: [{ id: "test-channel", provider: "youtube", displayName: "Canal de teste" }],
              });
              export const listSocialQueue = async () => window.network === "tiktok" ? unexpected() : ({
                publishingEnabled: true,
                jobs: [],
                media: [{ id: "test-short", name: "Orbita.mp4" }, { id: "test-other", name: "Estrelas.mp4" }],
              });
              export const previewSocialMedia = async () => ({ url: window.testVideo });
              export const scheduleSocialPost = async ({ data }) => {
                window.lastSchedule = data;
                window.scheduleAttempts = [...(window.scheduleAttempts || []), data];
                if (window.failNext) {
                  window.failNext = false;
                  return { error: "Falha de teste no segundo Short." };
                }
                return { id: "fixture" };
              };
              export const getTikTokOptions = unexpected, cancelSocialPost = unexpected,
                startSocialOAuth = unexpected, disconnectSocialConnection = unexpected;
              export const importYouTubeDrive = unexpected, importTikTokDrive = unexpected;
            `,
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch({ channel: "chrome" });
  const folder = mkdtempSync(join(tmpdir(), "mousefy-shorts-"));
  try {
    const tiktok = await browser.newPage({ viewport: { width: 390, height: 880 } });
    await tiktok.setContent("<main></main>");
    await tiktok.evaluate(() => (window.network = "tiktok"));
    await tiktok.addScriptTag({ content: code.outputFiles[0].text });
    await tiktok.getByRole("heading", { name: "TikTok · Em breve" }).waitFor();
    assert.equal(await tiktok.locator("form, button, a, video, select").count(), 0);
    assert.equal(await tiktok.evaluate(() => window.unexpectedSocialRequest), undefined);
    await tiktok.close();
    const sample = join(folder, "test.webm");
    execFileSync("ffmpeg", [
      "-v", "error", "-f", "lavfi", "-i", "color=s=32x48:d=1",
      "-an", "-c:v", "libvpx-vp9", sample,
    ]);
    const video = readFileSync(sample).toString("base64");
    const picture = join(folder, "cover.jpg");
    execFileSync("ffmpeg", [
      "-v", "error", "-f", "lavfi", "-i", "color=s=320x480",
      "-frames:v", "1", picture,
    ]);
    for (const [width, visibility] of [[390, "private"], [1366, "public"]]) {
      const page = await browser.newPage({
        viewport: { width, height: 880 },
        timezoneId: "America/Sao_Paulo",
      });
      await page.setContent(`<style>${css}</style><main class="automatic-workspace p-4"></main>`);
      await page.evaluate((base64) => {
        window.network = "youtube";
        window.testVideo = "data:video/webm;base64," + base64;
      }, video);
      await page.addScriptTag({ content: code.outputFiles[0].text });
      await page.getByLabel("Canal de destino").selectOption("test-channel");
      await page.getByLabel("Vídeo do Drive").selectOption("test-short");
      await page.waitForFunction(() => document.querySelector("video")?.readyState >= 1);
      await page.getByLabel("Título do Short").fill("Órbita");
      await page.getByLabel("Este vídeo é destinado a crianças?").selectOption("no");
      await page.getByLabel("Data e hora · America/Sao_Paulo").fill("2099-01-01T09:00");
      const consent = page.getByRole("checkbox", { name: /Revisei o vídeo/ });
      const submit = page.getByRole("button", { name: "Confirmar agendamento" });
      const select = page.getByLabel("Visibilidade");
      assert.equal(await select.inputValue(), "");
      await consent.check();
      assert.equal(await submit.isEnabled(), false);
      await select.selectOption(visibility);
      assert.equal(await consent.isChecked(), false);
      await page.getByText(
        visibility === "private" ? /permanecerá privado/ : /depois fica público/,
      ).waitFor();
      await consent.check();
      if (visibility === "private") {
        await page.getByLabel("Capa do Short (opcional)").setInputFiles(picture);
        await page.getByRole("img", { name: "Prévia da capa do Short" }).waitFor();
        assert.equal(await consent.isChecked(), false);
        await consent.check();
      }
      if (process.env.MOUSEFY_SHORTS_SCREENSHOTS)
        await page.screenshot({
          path: join(process.env.MOUSEFY_SHORTS_SCREENSHOTS, `mousefy-shorts-${width}.png`),
          fullPage: true,
        });
      await submit.click();
      await page.waitForFunction(() => Boolean(window.lastSchedule));
      const schedule = await page.evaluate(() => window.lastSchedule);
      assert.equal(schedule.settings.privacyStatus, visibility);
      if (visibility === "private") {
        assert.match(schedule.settings.cover, /^data:image\/jpeg;base64,/);
        assert.ok(schedule.settings.cover.length <= 300_000);
      }
      assert.equal(schedule.publishAt, "2099-01-01T12:00:00.000Z");
      assert.equal(await page.evaluate(() => window.unexpectedSocialRequest), undefined);
      console.log("YouTube", width, visibility, "OK");
      await page.close();
    }
    const batch = await browser.newPage({ viewport: { width: 390, height: 880 } });
    await batch.setContent("<main></main>");
    await batch.evaluate((base64) => {
      window.network = "youtube";
      window.startSection = "library";
      window.testVideo = "data:video/webm;base64," + base64;
    }, video);
    await batch.addScriptTag({ content: code.outputFiles[0].text });
    await batch.getByRole("checkbox", { name: "Selecionar Estrelas.mp4" }).check();
    await batch.getByRole("checkbox", { name: "Selecionar Orbita.mp4" }).check();
    await batch.getByRole("button", { name: "Planejar Shorts selecionados" }).click();
    await batch.getByLabel("Quantos vídeos por dia?").click();
    await batch.getByText("2 vídeos por dia", { exact: true }).click();
    await batch.getByLabel("Horário de publicação do vídeo 1").fill("08:00");
    await batch.getByLabel("Horário de publicação do vídeo 2").fill("09:00");
    await batch.getByPlaceholder("Ex.: Veja como montar um look para o dia a dia.").fill("Vídeo de teste");
    await batch.getByPlaceholder("Ex.: #moda, #lookdodia").fill("#órbita");
    await batch.getByRole("button", { name: "Aplicar horários" }).click();
    for (const [index, title] of ["Estrelas", "Orbita"].entries()) {
      await batch.getByText(`Revisar Short ${index + 1} de 2`).waitFor();
      const name = batch.getByLabel("Título do Short");
      assert.equal(await name.inputValue(), title);
      await name.fill(`Short revisado ${title}`);
      await batch.getByLabel("Visibilidade").selectOption("private");
      await batch.getByLabel("Este vídeo é destinado a crianças?").selectOption("no");
      assert.match(await batch.getByLabel(/Data e hora/).inputValue(), new RegExp(`T0${index + 8}:00$`));
      assert.equal(await batch.getByLabel("Descrição").inputValue(), "Vídeo de teste\n\n#órbita");
      const consent = batch.getByRole("checkbox", { name: /Revisei o vídeo/ });
      const submit = batch.getByRole("button", { name: "Confirmar agendamento" });
      assert.equal(await consent.isChecked(), false);
      await consent.check();
      if (index === 1) await batch.evaluate(() => (window.failNext = true));
      await submit.click();
      if (index === 1) {
        await batch.getByText("Falha de teste no segundo Short.").waitFor();
        assert.equal(await name.inputValue(), "Short revisado Orbita");
        await submit.click();
      }
    }
    const attempts = await batch.evaluate(() => window.scheduleAttempts);
    assert.deepEqual(attempts.map((item) => item.mediaAssetId), ["test-other", "test-short", "test-short"]);
    assert.deepEqual(attempts.map((item) => item.settings.title), [
      "Short revisado Estrelas", "Short revisado Orbita", "Short revisado Orbita",
    ]);
    console.log("YouTube lote em ordem com falha parcial OK");
    await batch.close();
  } finally {
    await browser.close();
    rmSync(join(folder, "test.webm"), { force: true });
    rmSync(join(folder, "cover.jpg"), { force: true });
    rmdirSync(folder);
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
