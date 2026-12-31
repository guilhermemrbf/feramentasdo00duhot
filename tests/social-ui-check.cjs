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
  const code = await esbuild.build({
    stdin: {
      contents: `
        import { createRoot } from "react-dom/client";
        import { SocialWorkspace } from "./src/components/postkit/SocialWorkspace";
        createRoot(document.querySelector("main")).render(
          <SocialWorkspace workspaceId="fixture" section="schedule" provider={window.network} />
        );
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
                media: [{ id: "test-short", name: "Orbita.mp4" }],
              });
              export const previewSocialMedia = async () => ({ url: window.testVideo });
              export const scheduleSocialPost = async ({ data }) => {
                window.lastSchedule = data;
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
    for (const [width, visibility] of [[390, "private"], [1366, "public"]]) {
      const page = await browser.newPage({
        viewport: { width, height: 880 },
        timezoneId: "America/Sao_Paulo",
      });
      await page.setContent("<main></main>");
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
      await submit.click();
      await page.waitForFunction(() => Boolean(window.lastSchedule));
      const schedule = await page.evaluate(() => window.lastSchedule);
      assert.equal(schedule.settings.privacyStatus, visibility);
      assert.equal(schedule.publishAt, "2099-01-01T12:00:00.000Z");
      assert.equal(await page.evaluate(() => window.unexpectedSocialRequest), undefined);
      console.log("YouTube", width, visibility, "OK");
      await page.close();
    }
  } finally {
    await browser.close();
    rmSync(join(folder, "test.webm"), { force: true });
    rmdirSync(folder);
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
