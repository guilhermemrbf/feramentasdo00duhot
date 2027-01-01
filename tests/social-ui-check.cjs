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
    const sheet = await compile(readFileSync(join(source, "styles.css"), "utf8"), {
      base: source,
      onDependency() {},
    });
    css = sheet.build(
      new Scanner({ sources: [{ base: source, pattern: "**/*.{ts,tsx}", negated: false }] }).scan(),
    );
  }
  const code = await esbuild.build({
    stdin: {
      contents: `
        import { createRoot } from "react-dom/client";
        import { useState } from "react";
        import { SocialWorkspace } from "./src/components/postkit/SocialWorkspace";
        function Fixture() {
          const [section, setSection] = useState(window.startSection || "schedule");
          const [workspaceId, setWorkspace] = useState("fixture");
          window.changeWorkspace = setWorkspace;
          window.changeSocialSection = setSection;
          return <SocialWorkspace workspaceId={workspaceId} section={section} onSection={setSection} provider={window.network} />;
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
          builder.onResolve(
            { filter: /(?:social-(queue|oauth|preferences)|(?:tiktok|youtube)-drive)\.functions/ },
            ({ path }) => ({
              path,
              namespace: "mock",
            }),
          );
          builder.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
            contents: `
              const unexpected = () => { window.unexpectedSocialRequest = true; };
              export const listSocialConnections = async () => window.network === "tiktok" ? unexpected() : ({
                configured: { youtube: true },
                accounts: [
                  { id: "test-channel", provider: "youtube", displayName: "Canal de teste" },
                  { id: "second-channel", provider: "youtube", displayName: "Segundo canal" },
                ],
              });
              export const listSocialQueue = async ({ data }) => {
                if (window.network === "tiktok") return unexpected();
                window.queueRequests = [...(window.queueRequests || []), data.accountId];
                if (window.delayFirstChannel && data.accountId === "test-channel")
                  await new Promise((resolve) => { window.resolveFirstChannel = resolve; });
                return {
                publishingEnabled: true,
                jobs: window.mockJobs || [],
                media: data.accountId === "test-channel"
                  ? [
                    { id: "test-short", name: "Orbita.mp4", folderId: "first-folder" },
                    { id: "test-other", name: "Estrelas.mp4", folderId: "second-folder" },
                    ...Array.from({ length: 25 }, (_, i) => ({ id: "extra-" + i, name: "Vídeo " + (i + 1) + ".mp4", folderId: "second-folder" })),
                  ]
                  : data.accountId === "second-channel" ? [{ id: "second-short", name: "Mar.mp4", folderId: "ocean-folder" }] : [],
                };
              };
              export const previewSocialMedia = async ({ data }) => {
                if (data.accountId !== (data.mediaAssetId === "second-short" ? "second-channel" : "test-channel"))
                  return unexpected();
                if (window.delayFirstPreview && data.mediaAssetId === "test-short")
                  await new Promise((resolve) => { window.resolveFirstPreview = resolve; });
                return { url: window.testVideo };
              };
              export const scheduleSocialPost = async ({ data }) => {
                window.lastSchedule = data;
                window.scheduleAttempts = [...(window.scheduleAttempts || []), data];
                if (window.failNext) {
                  window.failNext = false;
                  return { error: "Falha de teste no segundo Short." };
                }
                return { id: "fixture" };
              };
              export const getTikTokOptions = unexpected, cancelSocialAccountQueue = unexpected, cancelSocialPost = unexpected,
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
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=s=32x48:d=1",
      "-an",
      "-c:v",
      "libvpx-vp9",
      sample,
    ]);
    const video = readFileSync(sample).toString("base64");
    const picture = join(folder, "cover.jpg");
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=s=320x480",
      "-frames:v",
      "1",
      picture,
    ]);
    const repeat = await browser.newPage();
    await repeat.setContent('<main></main>');
    await repeat.evaluate(() => {
      window.network = "youtube";
      window.mockJobs = [{ id: "done", accountId: "test-channel", mediaAssetId: "test-short", state: "published", publishAt: "2026-01-01T10:00:00Z" }];
    });
    await repeat.addScriptTag({ content: code.outputFiles[0].text });
    await repeat.getByLabel("Canal do YouTube").selectOption("test-channel");
    await repeat.getByRole("checkbox", { name: "Selecionar Orbita.mp4" }).check();
    await repeat.getByRole("button", { name: "Planejar Short selecionado", exact: true }).click();
    const nextStep = repeat.getByRole("button", { name: "Próximo: dias e horários" });
    assert.equal(await nextStep.isDisabled(), true);
    assert.equal(await repeat.getByText(/Esses vídeos já foram publicados/).isVisible(), true);
    await repeat.getByRole("checkbox", { name: /Pular vídeos/ }).uncheck();
    assert.equal(await nextStep.isEnabled(), true);
    await repeat.close();
    for (const [width, visibility] of [
      [390, "private"],
      [1366, "public"],
    ]) {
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
      await page.getByRole("heading", { name: "Agendar Short" }).waitFor();
      const channel = page.getByLabel("Canal do YouTube");
      const orbit = page.getByRole("checkbox", { name: "Selecionar Orbita.mp4" });
      const quickSchedule = (title) =>
        page.getByRole("listitem").filter({ hasText: title }).getByRole("button", {
          name: "Agendar este Short",
        });
      assert.equal(await page.getByRole("heading", { name: /Vídeos na biblioteca/ }).count(), 0);
      assert.equal(await page.getByLabel("Título do Short").count(), 0);
      assert.equal(await page.evaluate(() => window.queueRequests), undefined);
      await channel.selectOption("test-channel");
      await orbit.waitFor();
      assert.equal(await page.getByLabel("Título do Short").count(), 0);
      if (visibility === "private") {
        await orbit.focus();
        await page.keyboard.press("Space");
        const planOne = page.getByRole("button", { name: "Planejar Short selecionado", exact: true });
        await planOne.focus();
        await page.keyboard.press("Enter");
        await page.getByRole("region", { name: "Planejar publicações" }).waitFor();
        await page.getByRole("button", { name: "Próximo: dias e horários" }).click();
        assert.equal(
          await page.getByRole("region", { name: "Planejar publicações" }).getByRole("list", {name:"Horários planejados"}).getByRole("listitem").count(),
          1,
        );
        await page.getByRole("button", { name: "Voltar à legenda e capa" }).click();
        await page.getByRole("button", { name: "Voltar à seleção de vídeos" }).click();
        assert.equal(await orbit.isChecked(), true);
        await orbit.uncheck();
        await page.evaluate(() => (window.delayFirstPreview = true));
        await quickSchedule("Orbita.mp4").click();
        await page.getByRole("button", { name: "Próximo: dias e horários" }).click();
        await page.getByRole("button", { name: "Próximo: revisar e agendar" }).click();
        await page.waitForFunction(() => Boolean(window.resolveFirstPreview));
        await channel.selectOption("second-channel");
        await page.getByRole("checkbox", { name: "Selecionar Mar.mp4" }).waitFor();
        await page.evaluate(() => {
          window.delayFirstPreview = false;
          window.resolveFirstPreview();
        });
        assert.equal(await page.locator("video").count(), 0);
        assert.equal(await orbit.count(), 0);
        await channel.selectOption("test-channel");
      }
      if (css) {
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
        await page.getByRole("heading", { name: /Vídeos na biblioteca/ }).waitFor();
        if (width < 1024) assert.equal(await page.getByLabel("Pasta da biblioteca").isVisible(), true);
        else assert.equal(await page.getByRole("heading", { name: "Pastas", exact: true }).isVisible(), true);
      }
      await quickSchedule("Orbita.mp4").click();
      const currentStep = page.getByRole("list", { name: "Etapas da programação" }).locator('[aria-current="step"]');
      assert.equal(await currentStep.textContent(), "2. Legenda e capa");
      await page.getByRole("button", { name: "Próximo: dias e horários" }).click();
      assert.equal(await currentStep.textContent(), "3. Dias e horários");
      await page.getByRole("button", { name: "Próximo: revisar e agendar" }).click();
      assert.equal(await currentStep.textContent(), "4. Revisar e agendar");
      await page.waitForFunction(() => document.querySelector("video")?.readyState >= 1);
      await page.getByLabel("Título do Short").fill("Órbita");
      await page.getByLabel("Descrição (opcional)").fill("Descrição individual");
      await page.getByLabel("Hashtags (opcionais)").fill("#órbita, céu");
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
      await page
        .getByText(visibility === "private" ? /permanecerá privado/ : /depois fica público/)
        .waitFor();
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
      assert.equal(schedule.settings.description, "Descrição individual\n\n#órbita #céu");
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
    await batch.route("https://mousefy.test/", (route) =>
      route.fulfill({ contentType: "text/html", body: "<main></main>" }),
    );
    await batch.goto("https://mousefy.test/");
    await batch.evaluate((base64) => {
      window.network = "youtube";
      window.startSection = "library";
      window.testVideo = "data:video/webm;base64," + base64;
    }, video);
    await batch.addScriptTag({ content: code.outputFiles[0].text });
    const channel = batch.getByLabel("Canal do YouTube");
    assert.equal(await batch.getByText("Google Drive para Shorts").count(), 0);
    await batch.evaluate(() => (window.delayFirstChannel = true));
    await channel.selectOption("test-channel");
    await batch.waitForFunction(() => Boolean(window.resolveFirstChannel));
    await channel.selectOption("second-channel");
    await batch.getByRole("checkbox", { name: "Selecionar Mar.mp4" }).check();
    await batch.evaluate(() => {
      window.delayFirstChannel = false;
      window.resolveFirstChannel();
    });
    assert.equal(await batch.getByRole("checkbox", { name: "Selecionar Orbita.mp4" }).count(), 0);
    await channel.selectOption("test-channel");
    assert.equal(
      await batch.getByRole("button", { name: "Planejar Shorts selecionados" }).count(),
      0,
    );
    assert.equal(await batch.getByRole("checkbox", { name: "Selecionar Mar.mp4" }).count(), 0);
    const stars = batch.getByRole("checkbox", { name: "Selecionar Estrelas.mp4" });
    await stars.check();
    await batch.getByLabel("Buscar vídeo").fill("nome sem resultado");
    assert.equal(await batch.getByRole("button", { name: "Selecionar resultados" }).isEnabled(), false);
    await batch.getByRole("button", { name: "Limpar seleção" }).click();
    await batch.getByLabel("Buscar vídeo").clear();
    assert.equal(await stars.isChecked(), false);
    await stars.check();
    const folders = batch.getByLabel("Pasta da biblioteca");
    await folders.selectOption("first-folder");
    assert.equal(await batch.getByRole("checkbox", { name: "Selecionar Estrelas.mp4" }).count(), 0);
    assert.equal(await batch.getByRole("checkbox", { name: "Selecionar Orbita.mp4" }).count(), 1);
    await folders.selectOption("second-folder");
    await batch.getByLabel("Ordenar vídeos").selectOption("reverse");
    assert.match(await batch.getByRole("checkbox").first().getAttribute("aria-label"), /Vídeo 25/);
    await batch.getByRole("button", { name: "Mostrar mais vídeos" }).click();
    assert.equal(await batch.getByRole("checkbox", { name: "Selecionar Estrelas.mp4" }).count(), 1);
    await batch.getByLabel("Buscar vídeo").fill("video 25");
    assert.equal(await batch.getByRole("checkbox").count(), 1);
    await batch.getByLabel("Buscar vídeo").fill("estrelas");
    assert.equal(await batch.getByRole("checkbox").count(), 1);
    await folders.selectOption("first-folder");
    await batch.getByRole("checkbox", { name: "Selecionar Orbita.mp4" }).check();
    await batch.evaluate(() => window.changeSocialSection("content"));
    const caption = batch.getByPlaceholder("Ex.: Veja como montar um look para o dia a dia.");
    await caption.fill("Vídeo de teste");
    await batch.getByPlaceholder("Ex.: #moda, #lookdodia").fill("#órbita");
    await batch.getByRole("button", { name: "Salvar padrão" }).click();
    await batch.getByText("Preferências salvas para o próximo planejamento.").waitFor();
    await channel.selectOption("second-channel");
    assert.equal(await caption.inputValue(), "");
    await channel.selectOption("test-channel");
    assert.equal(await caption.inputValue(), "Vídeo de teste");
    await batch.evaluate(() => window.changeSocialSection("library"));
    await batch.getByLabel("Ordenar vídeos").selectOption("name");
    await batch.getByRole("checkbox", { name: "Selecionar Orbita.mp4" }).check();
    await batch.getByRole("checkbox", { name: "Selecionar Estrelas.mp4" }).check();
    await batch.getByRole("button", { name: "Planejar Shorts selecionados" }).click();
    const ordering = batch.getByLabel("Ordem dos vídeos");
    const plannedNames = batch
      .getByRole("region", { name: "Planejar publicações" })
      .locator("ol li span.break-all");
    assert.equal(await ordering.inputValue(), "selection");
    await ordering.selectOption("random");
    await batch.getByRole("button", { name: "Próximo: dias e horários" }).click();
    const randomOrder = await plannedNames.allTextContents();
    assert.deepEqual(randomOrder.toSorted(), ["Estrelas.mp4", "Orbita.mp4"]);
    await batch.getByRole("button", { name: "Voltar à legenda e capa" }).click();
    await ordering.selectOption("numeric");
    await batch.getByLabel("Capa padrão dos Shorts (opcional)").setInputFiles(picture);
    await batch.getByRole("img", { name: "Prévia da capa do Short" }).waitFor();
    assert.equal(await caption.inputValue(), "Vídeo de teste");
    await batch.getByRole("button", { name: "Próximo: dias e horários" }).click();
    assert.deepEqual(await plannedNames.allTextContents(), ["Estrelas.mp4", "Orbita.mp4"]);
    await batch.getByLabel("Quantos vídeos por dia?").click();
    await batch.getByText("2 vídeos por dia", { exact: true }).click();
    await batch.getByLabel("Horário de publicação do vídeo 1").fill("08:00");
    await batch.getByLabel("Horário de publicação do vídeo 2").fill("09:00");
    const nextToReview = batch.getByRole("button", { name: "Próximo: revisar e agendar" });
    await nextToReview.click();
    await batch.getByRole("button", { name: "Voltar aos dias e horários" }).click();
    assert.equal(await batch.getByLabel("Horário de publicação do vídeo 2").inputValue(), "09:00");
    await nextToReview.click();
    for (const [index, title] of ["Estrelas", "Orbita"].entries()) {
      await batch.getByText(`Revisar Short ${index + 1} de 2`).waitFor();
      const name = batch.getByLabel("Título do Short");
      await batch.getByRole("img", { name: "Prévia da capa do Short" }).waitFor();
      if (index === 1) {
        assert.equal(await batch.getByRole("button", { name: "Voltar aos dias e horários" }).count(), 0);
        await batch.getByRole("button", { name: "Remover capa" }).click();
      }
      assert.equal(await name.inputValue(), title);
      await name.fill(`Short revisado ${title}`);
      await batch.getByLabel("Visibilidade").selectOption("private");
      await batch.getByLabel("Este vídeo é destinado a crianças?").selectOption("no");
      assert.match(
        await batch.getByLabel(/Data e hora/).inputValue(),
        new RegExp(`T0${index + 8}:00$`),
      );
      assert.equal(await batch.getByLabel("Descrição (opcional)").inputValue(), "Vídeo de teste");
      assert.equal(await batch.getByLabel("Hashtags (opcionais)").inputValue(), "#órbita");
      if (index === 1) {
        await batch.getByLabel("Descrição (opcional)").fill("");
        await batch.getByLabel("Hashtags (opcionais)").fill("#outro");
      }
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
    assert.deepEqual(
      attempts.map((item) => item.mediaAssetId),
      ["test-other", "test-short", "test-short"],
    );
    assert.deepEqual(
      attempts.map((item) => item.settings.title),
      ["Short revisado Estrelas", "Short revisado Orbita", "Short revisado Orbita"],
    );
    assert.ok(attempts.every((item) => item.accountId === "test-channel"));
    assert.deepEqual(
      attempts.map((item) => item.settings.description),
      ["Vídeo de teste\n\n#órbita", "#outro", "#outro"],
    );
    assert.match(attempts[0].settings.cover, /^data:image\/jpeg;base64,/);
    assert.equal(attempts[1].settings.cover, undefined);
    await batch.evaluate(() => window.changeWorkspace("next-fixture"));
    await batch.getByRole("button", { name: "Agendar Short", exact: true }).click();
    assert.equal(await batch.getByLabel("Canal do YouTube").inputValue(), "");
    assert.equal(await batch.getByRole("heading", { name: /Vídeos na biblioteca/ }).count(), 0);
    assert.equal(await batch.getByLabel("Título do Short").count(), 0);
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
