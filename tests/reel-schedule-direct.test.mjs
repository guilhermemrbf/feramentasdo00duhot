import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createReelDirectFlow,
  parseReelDirectFlow,
  reelDirectKeyword,
  reelDirectLink,
} from "../src/lib/reel-schedule-direct.ts";

test("shared Direct preserves copy and maps the first delivery button to the material URL", () => {
  const flow = {
    keyword: " MÁQUINA ",
    openingMessage: " Quer o guia? ",
    deliveryText: " Obrigado por seguir. ",
    buttons: [
      { title: " Abrir guia ", url: " https://example.com/guia " },
      { title: "Outra opção", url: "https://example.com/opcao" },
    ],
  };
  assert.deepEqual(parseReelDirectFlow(flow).payload, {
    keyword: "MÁQUINA",
    opening_message: "Quer o guia?",
    delivery_text: "Obrigado por seguir.",
    url: "https://example.com/guia",
    buttons: [
      { title: "Abrir guia", url: "https://example.com/guia" },
      { title: "Outra opção", url: "https://example.com/opcao" },
    ],
  });
});

test("shared Direct requires all copy and validated, unique button links", () => {
  const flow = { ...createReelDirectFlow(), keyword: "GUIA" };
  assert.match(parseReelDirectFlow(flow).error, /botões/);
  flow.buttons[0].url = "https://example.com/guia";
  assert.match(parseReelDirectFlow({ ...flow, deliveryText: " " }).error, /mensagem/);
  assert.match(
    parseReelDirectFlow({ ...flow, buttons: [...flow.buttons, { ...flow.buttons[0] }] }).error,
    /diferente/,
  );
});

test("per-Reel and shared inputs reject unsafe links and oversized normalized keywords", () => {
  assert.equal(reelDirectKeyword("ﬃ".repeat(30)), null);
  assert.equal(reelDirectLink("http://example.com/guia"), null);
  assert.equal(reelDirectLink("https://example.com/@teste"), null);
  assert.equal(reelDirectLink("https://example.com/" + "x".repeat(870)), null);
  assert.equal(reelDirectLink("https://example.com/guia"), "https://example.com/guia");
});
