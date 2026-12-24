const { chromium } = require(
  process.env.INTELLIGENCE_PG_TEST_DEPS + "/node_modules/playwright-core",
);
const esbuild = require("esbuild"),
  fs = require("fs"),
  assert = require("node:assert/strict");
(async () => {
  const code = await esbuild.build({
    stdin: {
      contents: `
import {createRoot} from 'react-dom/client';import {SocialWorkspace} from './src/components/postkit/SocialWorkspace';
createRoot(document.querySelector('main')).render(<SocialWorkspace workspaceId="w" section="schedule" provider={window.network} onSection={s=>window.section=s}/>)`,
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
        setup(b) {
          b.onResolve({ filter: /social-(queue|oauth).functions/ }, (a) => ({
            path: a.path,
            namespace: "mock",
          }));
          b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
            contents: `
export const listSocialConnections=async()=>({configured:{tiktok:true,youtube:true},accounts:[{id:'a',provider:window.network,displayName:'Conta demonstração',status:'connected'}]}),
listSocialQueue=async()=>({publishingEnabled:true,jobs:[],media:[{id:'v',name:'Demonstração.mp4'}]}),getTikTokOptions=async()=>({creator:{creatorUsername:'demo',creatorNickname:'Demonstração',privacyLevels:['SELF_ONLY'],maxVideoDurationSeconds:180}}),previewSocialMedia=async()=>({url:'https://fixture.test/video.mp4'}), scheduleSocialPost=async({data})=>{window.result=data;return {id:'test'}},cancelSocialPost=()=>{},startSocialOAuth=()=>{},disconnectSocialConnection=()=>{};`,
          }));
        },
      },
    ],
  });
  const b = await chromium.launch({ channel: "chrome" });
  try {
    for (const network of ["tiktok", "youtube"])
      for (const width of [390, 1366]) {
        const p = await b.newPage({ viewport: { width, height: 880 } });
        p.setDefaultTimeout(12000);
        await p.route("https://fixture.test/video.mp4", (route) =>
          route.fulfill({
            path: process.env.SOCIAL_VIDEO || "public/brand/mousefy-v8.mp4",
            contentType: "video/mp4",
          }),
        );
        await p.setContent('<main class="p-4"></main>');
        await p.addStyleTag({
          path:
            ".output/public/assets/" +
            fs.readdirSync(".output/public/assets").find((f) => /^styles-.*css$/.test(f)),
        });
        await p.evaluate((n) => (window.network = n), network);
        await p.addScriptTag({ content: code.outputFiles[0].text });
        await p.locator("select").nth(0).selectOption("a");
        await p.locator("select").nth(1).selectOption("v");
        await p.locator("[name=title]").fill("Conheça a Mousefy");
        await p
          .locator("select")
          .nth(2)
          .selectOption(network === "tiktok" ? "SELF_ONLY" : "no");
        if (network === "tiktok") await p.locator("[name=music]").check();
        await p.locator("[name=when]").fill("2030-02-01T12:00");
        assert(await p.locator("[type=submit]").isDisabled());
        await p.locator("video").evaluate((v) => {
          v.currentTime = 6.2;
        });
        await p.waitForFunction(() => {
          const v = document.querySelector("video");
          return v.readyState >= 2 && !v.seeking;
        });
        await p.locator("[name=approval]").check();
        assert(await p.locator("[type=submit]").isEnabled());
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
        if (process.env.SOCIAL_PREVIEW)
          await p.screenshot({
            path: process.env.SOCIAL_PREVIEW + "/" + network + "-" + width + ".png",
            fullPage: true,
          });
        await p.locator("[type=submit]").click();
        assert.equal(await p.evaluate(() => window.result?.provider), network);
        console.log(network, width, "OK");
        await p.close();
      }
  } finally {
    await b.close();
  }
})();
