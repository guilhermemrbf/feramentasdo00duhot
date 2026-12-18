import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDirectFlow } from "../src/lib/manychat-flow.ts";

test("O material de cada Reel fica ligado à verificação com nova consulta após Já segui", () => {
  const first = buildDirectFlow({
    publication: "Reel 01",
    keyword: "MUSE",
    mode: "follow",
    buttonTitles: ["Guia do Muse"],
  });
  const second = buildDirectFlow({
    publication: "Reel 09",
    keyword: "PROMPTS",
    mode: "follow",
    buttonTitles: ["Guia de prompts"],
  });
  assert.equal(first.nodes.find((n) => n.id === "delivery").detail, "Guia do Muse");
  assert.equal(second.nodes.find((n) => n.id === "delivery").detail, "Guia de prompts");
  assert.deepEqual(
    first.edges.filter((e) => e.target === "delivery").map((e) => e.source),
    ["check"],
  );
  assert.ok(first.edges.some((e) => e.source === "follow" && e.target === "check" && e.retry));
});

test("Entrega imediata não representa confirmação obrigatória", () => {
  const flow = buildDirectFlow({
    publication: "Reel 01",
    keyword: "MUSE",
    mode: "direct",
    buttonTitles: [],
  });
  assert.ok(!flow.nodes.some((n) => n.id === "check"));
  assert.ok(flow.edges.some((e) => e.source === "opening" && e.target === "delivery"));
});

test("Piloto MUSE acrescenta acompanhamento só quando habilitado", () => {
  const base = {
    publication: "Muse",
    keyword: "muse",
    mode: "follow",
    buttonTitles: ["Guia", "Skill", "Prompts"],
  };
  assert.equal(buildDirectFlow(base).nodes.length, 6);
  const flow = buildDirectFlow({ ...base, followup: true, invite: true });
  assert.equal(flow.nodes.length, 8);
  assert.ok(flow.edges.some((e) => e.source === "delivery" && e.target === "question"));
  assert.ok(flow.edges.some((e) => e.source === "question" && e.target === "invite"));
  assert.equal(buildDirectFlow({ ...base, followup: true, invite: false }).nodes.length, 7);
});
