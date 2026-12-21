import assert from "node:assert/strict";
import test from "node:test";
import { runMetaStoryBatch } from "./meta-story-pilot.mjs";

const first = { id: "photo-a", link: "https://example.com/a" };
const second = { id: "photo-b", link: "https://example.com/b" };

function fixture(overrides = {}) {
  const events = [];
  const adapter = {
    prepare: async (item) => events.push(`check:${item.id}:${item.link}`),
    saveState: async (item, state) => events.push(`state:${item.id}:${state}`),
    submit: async (item) => events.push(`submit:${item.id}`),
    verify: async (item) => events.push(`verify:${item.id}`),
    ...overrides,
  };
  return { events, adapter };
}

test("each photo goes through prep, a durable sending marker, and Meta verification", async () => {
  const { adapter, events } = fixture();
  await runMetaStoryBatch([first, second], adapter);
  assert.deepEqual(events, [
    "check:photo-a:https://example.com/a", "state:photo-a:sending", "submit:photo-a",
    "verify:photo-a", "state:photo-a:scheduled",
    "check:photo-b:https://example.com/b", "state:photo-b:sending", "submit:photo-b",
    "verify:photo-b", "state:photo-b:scheduled",
  ]);
});

test("stops the batch if the composer cannot verify the link or destination before sending", async () => {
  const { adapter, events } = fixture({ prepare: async () => { throw Error("Conta divergente"); } });
  await assert.rejects(runMetaStoryBatch([first, second], adapter), /Conta divergente/);
  assert.deepEqual(events, ["state:photo-a:failed"]);
});

test("keeps an uncertain submission for review and prevents the next item from being sent", async () => {
  const { adapter, events } = fixture({ verify: async () => { throw Error("Horário indisponível"); } });
  await assert.rejects(runMetaStoryBatch([first, second], adapter), /Horário indisponível/);
  assert.deepEqual(events, [
    "check:photo-a:https://example.com/a", "state:photo-a:sending", "submit:photo-a",
    "state:photo-a:review",
  ]);
});

test("a resumed batch skips confirmed items and blocks any item with an uncertain send", async () => {
  const { adapter, events } = fixture();
  await assert.rejects(runMetaStoryBatch([
    { ...first, state: "scheduled" }, { ...second, state: "sending" },
  ], adapter), /revisão/i);
  assert.deepEqual(events, []);
});

test("pilot accepts future dates within its scheduling window and rejects invalid media or times", async () => {
  const { validateMetaPilot } = await import("./meta-story-composer.mjs");
  const now = Date.parse("2026-12-11T19:00:00Z");
  const item = { id: "test-photo", mediaName: "test.png", scheduledAt: "2026-12-11T19:30:00Z" };
  const batch = { username: "jajasapecaa", items: [item] };
  const photos = { "test-photo": "data:image/png;base64,AA==" };
  assert.doesNotThrow(() => validateMetaPilot(batch, photos, now));
  assert.doesNotThrow(() => validateMetaPilot({ ...batch, username: "other" }, photos, now));
  assert.throws(() => validateMetaPilot({ ...batch, items: [{ ...item, mediaName: "test.mp4" }] }, photos, now), /PNG ou JPEG/);
  assert.throws(() => validateMetaPilot({ ...batch, items: [{ ...item, scheduledAt: "2026-12-11T19:05:00Z" }] }, photos, now), /20 minutos/);
  assert.doesNotThrow(() => validateMetaPilot({ ...batch, items: [{ ...item, scheduledAt: "2026-12-12T19:30:00Z" }] }, photos, now));
  assert.throws(() => validateMetaPilot({ ...batch, items: [{ ...item, scheduledAt: "2027-01-10T19:30:00Z" }] }, photos, now), /29 dias/);
});

test("the compositor waits for the final button and adjusts segmented time controls", async () => {
  const { createRequire } = await import("node:module");
  const { join } = await import("node:path");
  const require = createRequire(join(process.env.USERPROFILE, "MousefyConnect-test-tools", "package.json"));
  const { chromium } = require("playwright");
  const { metaStoryPageAction } = await import("./meta-story-composer.mjs");
  const browser = await chromium.launch({ channel: "chromium", headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(`
      <h1>@sapecamariaaa</h1>
      <button role="combobox" aria-expanded="false"><img alt="Instagram">sapecamariaaa</button>
    `);
    await page.addScriptTag({ content: "window.metaStoryPageAction = " + metaStoryPageAction.toString() });
    assert.deepEqual(await page.evaluate(() => window.metaStoryPageAction("read-account")),
      { ok: true, value: "sapecamariaaa" });
    await page.locator("h1").evaluate((heading) => { heading.textContent = "@jajasapecaa"; });
    assert.deepEqual(await page.evaluate(() => window.metaStoryPageAction("read-account")),
      { ok: false, value: null });
    await page.setContent(`
      <div><span>@sapecamariaaa</span><a href="#">Ir para o Instagram</a></div>
      <button><span>sapecamariaaa</span></button>
    `);
    await page.addScriptTag({ content: "window.metaStoryPageAction = " + metaStoryPageAction.toString() });
    assert.deepEqual(await page.evaluate(() => window.metaStoryPageAction("read-account")),
      { ok: true, value: "sapecamariaaa" });
    await page.setContent(`
      <div role="combobox" aria-label="Compartilhar em"><img alt="Instagram">jajasapecaa</div>
      <section>
        <button id="mode" role="radio" aria-checked="true">Programar</button>
        <input aria-label="Seletor de data" value="11 de dezembro de 2026">
        <input aria-label="horas" aria-valuenow="17">
        <input aria-label="minutos" aria-valuenow="26">
      </section>
      <footer><button>Cancelar</button><button id="submit" disabled>Programar</button></footer>
      <script>
        document.getElementById("mode").onclick = () => { document.body.dataset.wrongClick = "true"; };
        document.getElementById("submit").onclick = () => {
          document.body.dataset.submitted = "true";
          document.body.append("Seu story foi programado.");
        };
        setTimeout(() => { document.getElementById("submit").disabled = false; }, 400);
      </script>
    `);
    await page.addScriptTag({ content: "window.metaStoryPageAction = " + metaStoryPageAction.toString() });
    const input = { submitUnavailable: "Botão indisponível", username: "jajasapecaa", timeMismatch: "Horário divergente",
      slot: { day: "11", month: "dezembro", year: "2026", hour: "17", minute: "26" } };
    const check = await page.evaluate(([action, input]) => window.metaStoryPageAction(action, input), ["submit-ready", input]);
    assert.equal(check.ok, true, check.error);
    assert.equal(await page.locator("body").getAttribute("data-submitted"), null);
    const result = await page.evaluate(([action, input]) => window.metaStoryPageAction(action, input), ["submit", input]);
    assert.equal(result.ok, true, result.error);
    assert.equal(await page.locator("body").getAttribute("data-submitted"), "true");
    assert.equal(await page.locator("body").getAttribute("data-wrong-click"), null);
    await page.setContent(`
      <div role="combobox" aria-label="Compartilhar em"><img alt="Instagram">jajasapecaa</div>
      <button aria-pressed="false">Programar</button>
      <section>
        <input aria-label="Seletor de data" value="11 de dezembro de 2026">
        <input role="spinbutton" aria-label="horas" aria-valuenow="20">
        <input role="spinbutton" aria-label="minutos" aria-valuenow="36">
      </section>
      <script>
        for (const field of document.querySelectorAll('[role="spinbutton"]')) {
          field.addEventListener("input", () => { field.value = ""; });
          field.addEventListener("keydown", (event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            const max = field.getAttribute("aria-label") === "horas" ? 23 : 59;
            const current = Number(field.getAttribute("aria-valuenow"));
            const next = current + (event.key === "ArrowUp" ? 1 : -1);
            if (next >= 0 && next <= max) field.setAttribute("aria-valuenow", String(next));
          });
        }
      </script>
    `);
    await page.addScriptTag({ content: "window.metaStoryPageAction = " + metaStoryPageAction.toString() });
    const clock = await page.evaluate((input) => window.metaStoryPageAction("time", input), {
      username: "jajasapecaa", timeMismatch: "Horário divergente",
      slot: { day: "11", month: "dezembro", year: "2026", hour: "18", minute: "58" },
    });
    assert.equal(clock.ok, true, clock.error);
    assert.equal(await page.getByRole("spinbutton", { name: "horas" }).getAttribute("aria-valuenow"), "18");
    assert.equal(await page.getByRole("spinbutton", { name: "minutos" }).getAttribute("aria-valuenow"), "58");
    await page.locator('input[aria-label="horas"]').evaluate((field) => {
      field.replaceWith(field.cloneNode());
    });
    const refusal = await page.evaluate((input) => window.metaStoryPageAction("time", input), {
      username: "jajasapecaa", timeMismatch: "Horário divergente",
      slot: { day: "11", month: "dezembro", year: "2026", hour: "17", minute: "58" },
    });
    assert.equal(refusal.ok, false);
    assert.match(refusal.error, /não aceitou o ajuste de hora/);
    await page.setContent(`
      <button role="tab" aria-selected="true">Programado</button>
      <div role="row" aria-label="Instagram Foto · 5 segundos Sexta, 11 de dezembro 18:58">
        <div role="cell"><img alt="Instagram"></div>
      </div>
      <div role="row" aria-label="Facebook Foto · 5 segundos Sexta, 11 de dezembro 18:58"></div>
      <div role="row" aria-label="Instagram Vídeo · 5 segundos Sexta, 11 de dezembro 18:58"></div>
      <div role="row" aria-label="Instagram Foto · 5 segundos Sexta, 11 de dezembro 18:59"></div>
    `);
    await page.addScriptTag({ content: "window.metaStoryPageAction = " + metaStoryPageAction.toString() });
    const scheduled = await page.evaluate((slot) => window.metaStoryPageAction("scheduled", slot), {
      day: "11", month: "dezembro", year: "2026", hour: "18", minute: "58",
    });
    assert.deepEqual(scheduled, { ok: true, value: 1 });
    await page.setContent(`
      <div role="combobox" aria-label="Compartilhar em"><img alt="Instagram">sapecamariaaa</div>
      <button aria-pressed="false">Programar</button>
      <input aria-label="Seletor de data" value="31 de dezembro de 2026" readonly>
      <input aria-label="Horas" value="09">
      <input aria-label="Minutos" value="15">
      <div role="dialog" id="calendar" hidden>
        <h2>dezembro de 2026</h2>
        <button aria-label="Próximo mês">›</button>
        <div id="days" role="grid"><button aria-label="1 de dezembro de 2026">1</button></div>
      </div>
      <footer><button>Cancelar</button><button id="submit">Programar</button></footer>
      <script>
        const date = document.querySelector('input[aria-label="Seletor de data"]');
        const calendar = document.querySelector("#calendar");
        date.onclick = () => { calendar.hidden = false; };
        calendar.querySelector('button[aria-label="Próximo mês"]').onclick = () => {
          calendar.querySelector("h2").textContent = "janeiro de 2027";
          document.querySelector("#days").innerHTML = '<button aria-label="sexta-feira, 1 de janeiro de 2027">1</button>';
          document.querySelector("#days button").onclick = () => {
            date.value = "1 de janeiro de 2027";
            calendar.hidden = true;
          };
        };
        document.querySelector("#submit").onclick = () => { document.body.dataset.submitted = "true"; };
      </script>
    `);
    await page.addScriptTag({ content: "window.metaStoryPageAction = " + metaStoryPageAction.toString() });
    const tomorrow = { username: "sapecamariaaa", timeMismatch: "Horário divergente",
      slot: { day: "1", month: "janeiro", year: "2027", hour: "09", minute: "15" } };
    assert.deepEqual(await page.evaluate((input) => window.metaStoryPageAction("time", input), tomorrow), { ok: true });
    assert.equal(await page.getByRole("textbox", { name: "Seletor de data" }).inputValue(), "1 de janeiro de 2027");
    const dateField = page.locator('input[aria-label="Seletor de data"]');
    const december = { ...tomorrow, slot: { ...tomorrow.slot, day: "14", month: "dezembro", year: "2026" } };
    for (const [value, placeholder, expected] of [
      ["Dec 14, 2026", "", true], ["14 de dez. de 2026", "", true], ["Monday, December 14, 2026", "", true],
      ["12/14/2026", "", true], ["14/12/2026", "", true], ["2026-12-14", "", true],
      ["Dec 15, 2026", "", false], ["Dec 14, 2027", "", false], ["12/14/2026", "DD/MM/AAAA", false],
      ["01/12/2026", "", false], ["01/12/2026", "DD/MM/AAAA", true], ["01/12/2026", "MM/DD/YYYY", false],
    ]) {
      await dateField.evaluate((field, props) => { Object.assign(field, props); }, { value, placeholder });
      const requested = value === "01/12/2026" ? { ...december, slot: { ...december.slot, day: "1" } } : december;
      const result = await page.evaluate((input) => window.metaStoryPageAction("submit-ready", input), requested);
      assert.equal(result.ok, expected, value + " " + placeholder);
    }
    await page.locator('input[aria-label="Seletor de data"]').evaluate((field) => {
      field.value = "2 de janeiro de 2027";
    });
    const wrongDay = await page.evaluate((input) => window.metaStoryPageAction("submit", input), tomorrow);
    assert.deepEqual(wrongDay, { ok: false, error: "Horário divergente" });
    assert.equal(await page.locator("body").getAttribute("data-submitted"), null);
  } finally {
    await browser.close();
  }
});

test("a Story in review blocks only its original slot", async () => {
  const { getMetaPilotResumeState } = await import("./meta-story-pilot.mjs");
  const oldSlot = "2026-12-11T19:30:00.000Z";
  const newSlot = "2026-12-11T20:00:00.000Z";
  const entries = { [oldSlot]: { state: "review", fingerprint: "previous" } };
  assert.equal(getMetaPilotResumeState({ ...first, scheduledAt: newSlot }, entries), undefined);
  assert.throws(() => getMetaPilotResumeState({ ...first, scheduledAt: oldSlot }, entries), /16:30/);
  assert.equal(entries[oldSlot].state, "review");
});

test("an interrupted send stays blocked at its original slot", async () => {
  const { getMetaPilotResumeState } = await import("./meta-story-pilot.mjs");
  const item = { ...first, scheduledAt: "2026-12-11T19:30:00.000Z" };
  assert.throws(() => getMetaPilotResumeState(item, { [item.scheduledAt]: { state: "sending" } }), /revisão/);
  assert.equal(getMetaPilotResumeState(item, { [item.scheduledAt]: { state: "failed" } }), "failed");
});

test("the agenda includes confirmed upcoming Stories from existing Connect records", async () => {
  const { getMetaPilotScheduledStories } = await import("./meta-story-pilot.mjs");
  const now = Date.parse("2026-12-11T19:00:00Z");
  const entries = {
    "2026-12-11T19:35:00.000Z": { state: "scheduled", fingerprint: JSON.stringify({ id: "b", mediaName: "segunda.jpg" }) },
    "2026-12-11T19:30:00.000Z": { state: "scheduled", fingerprint: JSON.stringify({ id: "a", mediaName: "primeira.jpg" }) },
    "2026-12-11T19:31:00.000Z": { state: "review", fingerprint: JSON.stringify({ id: "c", mediaName: "revisão.jpg" }) },
    "2026-12-11T18:35:00.000Z": { state: "scheduled", fingerprint: JSON.stringify({ id: "d", mediaName: "passado.jpg" }) },
    "2026-12-11T20:35:00.000Z": { state: "scheduled", fingerprint: "invalid" },
  };
  assert.deepEqual(getMetaPilotScheduledStories(entries, now), [
    { mediaName: "primeira.jpg", scheduledAt: "2026-12-11T19:30:00.000Z" },
    { mediaName: "segunda.jpg", scheduledAt: "2026-12-11T19:35:00.000Z" },
  ]);
});

test("uses the last visited Meta home in the same window and checks the composer before uploading", async (t) => {
  const { createMetaStoryAdapter, readMetaStoryDestination } = await import("./meta-story-composer.mjs");
  const steps = [];
  const metaOrigin = "https://business.facebook.com";
  const metaHome = metaOrigin + "/latest/?business_id=333&asset_id=444";
  const visited = [];
  let url = metaHome;
  let matchesComposer = true;
  const previousChrome = globalThis.chrome;
  t.after(() => { globalThis.chrome = previousChrome; });
  globalThis.chrome = {
    tabs: {
      async query({ windowId, url: pattern }) {
        assert.equal(windowId, 9);
        assert.equal(pattern, metaOrigin + "/*");
        return [
          { id: 3, lastAccessed: 100, status: "complete", url: metaOrigin + "/latest/home?business_id=111&asset_id=222" },
          { id: 4, lastAccessed: 200, status: "complete", url },
        ];
      },
      async create(options) {
        assert.equal(options.windowId, 9);
        assert.equal(options.active, false);
        visited.push(url = options.url);
        return { id: 1 };
      },
      async update(_id, options) { if (options.url) visited.push(url = options.url); },
      async get() { return { status: "complete", url }; },
    },
    scripting: {
      async executeScript({ target, args: [action, input] }) {
        steps.push(action);
        if (action === "read-account") {
          assert.equal(target.tabId, 4);
          return [{ result: { ok: true, value: "sapecamariaaa" } }];
        }
        if (action === "check-composer") {
          assert.equal(input.username, "sapecamariaaa");
          if (!matchesComposer) return [{ result: { ok: false, error: "Conta divergente" } }];
        }
        return [{ result: { ok: true, value: action === "scheduled" ? 0 : true } }];
      },
    },
  };
  const destination = await readMetaStoryDestination(9);
  assert.equal(destination.username, "sapecamariaaa");
  const item = { id: "story", scheduledAt: "2026-12-11T19:30:00Z" };
  const adapter = createMetaStoryAdapter({}, async () => {}, undefined, destination);
  matchesComposer = false;
  await assert.rejects(adapter.prepare(item), /Conta divergente/);
  assert.deepEqual(steps, ["read-account", "check-composer"]);
  assert.equal(visited[0], metaOrigin + "/latest/story_composer?business_id=333&asset_id=444");
  await assert.rejects(readMetaStoryDestination(9), /página inicial/);

  matchesComposer = true;
  await adapter.prepare(item);
  assert.equal(visited[2], metaOrigin + "/latest/posts/scheduled_stories?business_id=333&asset_id=444");
  assert.ok(steps.includes("upload"));
  assert.ok(!steps.includes("submit"));
});

test("confirms a linked Meta account without changing the user's active tab", async (t) => {
  const previousChrome = globalThis.chrome;
  t.after(() => { globalThis.chrome = previousChrome; });
  const origin = "https://business.facebook.com";
  const events = [];
  const tabs = new Map([[7, { id: 7, index: 0 }], [20, { id: 20, active: true }]]);
  const session = {};
  let listener;
  let profile;
  const noop = { addListener() {} };
  globalThis.chrome = {
    action: { onClicked: noop },
    permissions: { contains: async () => true },
    runtime: {
      getManifest: () => ({ externally_connectable: {} }),
      getURL: () => "chrome-extension://mock/panel.html",
      onMessage: noop,
      onMessageExternal: { addListener(callback) { listener = callback; } },
    },
    storage: {
      local: { get: async () => ({}) },
      session: {
        get: async (key) => ({ [key]: session[key] }),
        set: async (value) => Object.assign(session, value),
      },
    },
    tabs: {
      onRemoved: noop,
      async create({ windowId, active }) {
        assert.equal(active, true);
        const tab = { id: 8, windowId, active: false, status: "complete", url: origin + "/business/loginpage/" };
        tabs.set(8, tab);
        return tab;
      },
      async get(id) { if (!tabs.has(id)) throw Error("Closed"); return tabs.get(id); },
      async update(id) { events.push(["focus", id]); return tabs.get(id); },
      async remove(id) { events.push(["close", id]); tabs.delete(id); },
    },
    scripting: { executeScript: async () => [{ result: { ok: true, value: profile } }] },
  };
  await import("./background.js");
  const sender = { tab: { id: 7, windowId: 1 }, frameId: 0, url: "https://mausehot.vercel.app/automacao-instagram" };
  const request = (kind, fields) => new Promise((resolve) =>
    listener({ kind, protocol: 1, actorId: "operator", ...fields }, sender, resolve));
  const status = () => request("meta-story-login-status", { usernames: ["jajasapecaa", "sapecamariaaa"] });
  assert.deepEqual(await request("meta-story-login-open", { previousUsername: "jajasapecaa" }), { ok: true, value: true });
  assert.deepEqual(await status(), { ok: true, value: null });
  const tab = tabs.get(8);
  tab.url = origin + "/latest/?business_id=333&asset_id=444";
  profile = "jajasapecaa";
  assert.deepEqual(await status(), { ok: true, value: null });
  profile = "unlinked";
  assert.deepEqual(await status(), { ok: true, value: { unlinkedUsername: "unlinked" } });
  assert.deepEqual(events, []);
  profile = "sapecamariaaa";
  assert.deepEqual(await status(), { ok: true, value: { username: profile } });
  assert.deepEqual(events, [["close", 8]]);
  assert.ok(tabs.has(20));
  assert.deepEqual(await request("meta-story-account"), { ok: true, value: { username: profile } });
  events.length = 0;
  assert.deepEqual(await request("meta-story-login-open", { previousUsername: profile }), { ok: true, value: true });
  const activeMeta = tabs.get(8);
  activeMeta.url = origin + "/latest/?business_id=333&asset_id=444";
  activeMeta.active = true;
  tabs.get(20).active = false;
  profile = "jajasapecaa";
  assert.deepEqual(await status(), { ok: true, value: { username: profile } });
  assert.deepEqual(events, []);
  assert.ok(tabs.has(8));
});

test("uses only the selected Instagram in this window and closes only the temporary tab", async t => {
  const { resolveStoryDestination } = await import("./meta-story-composer.mjs");
  const old = globalThis.chrome;
  t.after(() => { globalThis.chrome = old; });
  const home = id => ({ id, status:"complete", url:"https://business.facebook.com/latest/home?business_id=123&asset_id="+id });
  let tabs = [home(8), home(7)];
  const closed=[];
  globalThis.chrome = {
    tabs:{
      query: async ({windowId}) => {assert.equal(windowId, 3); return tabs;},
      get: async id => home(id),
      create: async opts => {assert.equal(opts.active,false);assert.equal(opts.windowId,3);return home(9);},
      remove: async id => closed.push(id),
    },
    scripting:{ executeScript: async ({target}) => [{result:{ok:true,value:target.tabId===7?"loja":"outro"}}] }
  };
  assert.equal((await resolveStoryDestination(3,"Loja")).username,"loja");
  assert.deepEqual(closed,[]);
  tabs=[];
  assert.equal((await resolveStoryDestination(3,"outro")).username,"outro");
  assert.deepEqual(closed,[9]);
  await assert.rejects(resolveStoryDestination(3,"loja"),/@loja/);
  assert.deepEqual(closed,[9,9]);
});
