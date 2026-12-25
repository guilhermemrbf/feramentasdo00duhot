const { chromium } = require(
  process.env.INTELLIGENCE_PG_TEST_DEPS + "/node_modules/playwright-core",
);
const esbuild = require("esbuild");
const assert = require("node:assert/strict");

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
          builder.onResolve({ filter: /social-(queue|oauth).functions/ }, ({ path }) => ({
            path,
            namespace: "mock",
          }));
          builder.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
            contents: `
              const unexpected = () => { window.unexpectedSocialRequest = true; };
              export const listSocialConnections = unexpected, listSocialQueue = unexpected,
                getTikTokOptions = unexpected, previewSocialMedia = unexpected,
                scheduleSocialPost = unexpected, cancelSocialPost = unexpected,
                startSocialOAuth = unexpected, disconnectSocialConnection = unexpected;
            `,
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const [network, name] of [
      ["tiktok", "TikTok"],
      ["youtube", "YouTube Shorts"],
    ]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 880 } });
      await page.setContent("<main></main>");
      await page.evaluate((provider) => (window.network = provider), network);
      await page.addScriptTag({ content: code.outputFiles[0].text });
      await page.getByRole("heading", { name: `${name} · Em breve` }).waitFor();
      assert.equal(await page.locator("form, button, a, video, select").count(), 0);
      assert.equal(await page.evaluate(() => window.unexpectedSocialRequest), undefined);
      console.log(network, "OK");
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
