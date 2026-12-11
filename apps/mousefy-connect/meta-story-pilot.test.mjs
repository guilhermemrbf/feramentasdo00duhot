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

test("pilot accepts connected account names and rejects non-photo media, too-soon slots and another day", async () => {
  const { validateMetaPilot } = await import("./meta-story-composer.mjs");
  const now = Date.parse("2026-12-11T19:00:00Z");
  const item = { id: "test-photo", mediaName: "test.png", scheduledAt: "2026-12-11T19:30:00Z" };
  const batch = { username: "jajasapecaa", items: [item] };
  const photos = { "test-photo": "data:image/png;base64,AA==" };
  assert.doesNotThrow(() => validateMetaPilot(batch, photos, now));
  assert.doesNotThrow(() => validateMetaPilot({ ...batch, username: "other" }, photos, now));
  assert.throws(() => validateMetaPilot({ ...batch, items: [{ ...item, mediaName: "test.mp4" }] }, photos, now), /PNG ou JPEG/);
  assert.throws(() => validateMetaPilot({ ...batch, items: [{ ...item, scheduledAt: "2026-12-11T19:05:00Z" }] }, photos, now), /20 minutos/);
  assert.throws(() => validateMetaPilot({ ...batch, items: [{ ...item, scheduledAt: "2026-12-12T19:30:00Z" }] }, photos, now), /horários de hoje/);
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
  const metaHome = metaOrigin + "/latest/home?business_id=333&asset_id=444";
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
