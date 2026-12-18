import test from "node:test";
import assert from "node:assert/strict";
import { preview, validate } from "../tools/gmr-preview.mjs";
import { readFileSync } from "node:fs";
const cfg = process.env.GMR_CONFIG
  ? JSON.parse(readFileSync(process.env.GMR_CONFIG, "utf8").replace(/^\uFEFF/, ""))
  : {
      botoes: [
        {},
        { url: "https://example.com/skill" },
        { url: "https://chat.whatsapp.com/Fixture" },
      ],
      followUp: {
        delayMinutos: 30,
        respostas: { Consegui: 1 },
        conviteWhatsApp: {
          delayMinutosDepoisDaPergunta: 120,
          enviarComOuSemResposta: true,
          url: "https://chat.whatsapp.com/Fixture",
        },
      },
    };
const reel = {
  id: "01",
  palavra: "MUSE",
  link_publico: "https://example.com/guide",
  liberado: false,
};
const run = (events, channel = "comment", text = "muse", rules = [reel]) =>
  preview(cfg, rules, { channel, text, id: "01" }, events);
const flow = [
  [1, "Quero receber"],
  [2, "confirm", true],
  [3, "accepted"],
  [33, "tick"],
];
test("só a palavra exata e o Reel correto entram", () => {
  assert.equal(run([], "dm", "quero muse").length, 0);
  assert.equal(run([], "dm", " MUSE ").length, 1);
  assert.equal(run([], "comment", "outra").length, 0);
  assert.equal(run([], "dm", "muse", [reel, { ...reel, id: "02" }]).length, 0);
  assert.equal(run([], "comment", "muse", [{ ...reel, id: "02" }]).length, 0);
});
test("sem seguidor ou aceite, sem acompanhamento", () => {
  assert.deepEqual(
    run([
      [1, "Quero receber"],
      [2, "confirm", false],
      [32, "tick"],
    ]).map((x) => x.kind),
    ["opening", "follow"],
  );
  assert.equal(run(flow.filter((x) => x[1] !== "accepted")).at(-1).kind, "guide");
  assert.equal(
    run([
      [1, "Quero receber"],
      [2, "confirm", false],
      [3, "Já segui"],
      [4, "confirm", true],
    ]).at(-1).kind,
    "guide",
  );
});
test("somente o guia varia", () => {
  const a = run(flow)[1].buttons,
    b = run(flow, "dm", "muse", [{ ...reel, link_publico: "https://example.com/b" }])[1].buttons;
  assert.equal(a.length, 3);
  assert.notEqual(a[0][1], b[0][1]);
  assert.deepEqual(a.slice(1), b.slice(1));
  assert.throws(() => validate(cfg, { ...reel, link_publico: null }));
});
for (const reply of ["Consegui", "Preciso de ajuda", "Tenho uma dúvida", null]) {
  test("convite único após 120 minutos com " + reply, () => {
    const trace = run([
      ...flow,
      [34, "tick"],
      ...(reply ? [[40, reply]] : []),
      [152, "tick"],
      [153, "tick"],
      [160, "tick"],
    ]);
    assert.equal(trace.filter((x) => x.kind === "question").length, 1);
    assert.deepEqual(
      trace.filter((x) => x.kind === "invite").map((x) => x.time),
      [153],
    );
    assert.equal(
      trace.some((x) => x.kind === "human"),
      !!reply,
    );
  });
}
test("saída, pausa, expiração e duplicação de aceite", () => {
  for (const e of [
    [40, "SAIR!"],
    [40, "pause"],
    [40, "stop"],
  ])
    assert.ok(!run([...flow, e, [153, "tick"]]).some((x) => x.kind === "invite"));
  assert.equal(run([...flow, [1441, "tick"]]).at(-1).kind, "question");
  assert.equal(run([...flow, [35, "accepted"], [153, "tick"]]).at(-1).kind, "invite");
});

test("deduplica o evento livre sem reiniciar fluxo expirado", () => {
  const trace = run([
    ...flow,
    [38, "oi", null, "a"],
    [39, "oi", null, "a"],
    [1500, "tarde"],
    [1510, "tick"],
  ]);
  assert.equal(trace.filter((x) => x.kind === "human").length, 2);
  assert.ok(!trace.some((x) => x.kind === "invite"));
});
