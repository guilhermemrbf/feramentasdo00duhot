import assert from "node:assert/strict";
import { test } from "node:test";

import { gmrKeywordMatch } from "../src/lib/manychat-gmr-variants.ts";

test("aceita variações de escrita e pedidos explícitos da palavra-chave", () => {
  const cases = [
    ["Muse", "MUSE"],
    ["muse", "MUSE"],
    ["MUSE!", "MUSE"],
    ["Múse", "MUSE"],
    ["mu se", "MUSE"],
    ["Mues", "MUSE"],
    ["MUse 😀", "MUSE"],
    ["MUse por favor", "MUSE"],
    ["quero o guia MUSE", "MUSE"],
    ["nuven", "NUVEM"],
    ["estlo", "ESTILO"],
    ["campnha", "CAMPANHA"],
    ["MUSEE", "MUSE"],
    ["SKY", "SKY"],
  ];

  for (const [text, keyword] of cases) {
    assert.equal(gmrKeywordMatch(text, keyword), true, JSON.stringify({ text, keyword }));
  }
});

test("rejeita mensagens genéricas, negativas e palavras com outro significado", () => {
  const cases = [
    ["quero o guia", "MUSE"],
    ["manda por favor", "MUSE"],
    ["achei o vídeo interessante", "MUSE"],
    ["não quero muse", "MUSE"],
    ["NAO QUERO MUSE!", "MUSE"],
    ["SKILLS", "MUSE"],
    ["ME USE", "MUSE"],
    ["use", "MUSE"],
    ["museu", "MUSE"],
    ["muda", "MUSE"],
    ["quero", "MUSE"],
    ["pare", "MUSE"],
    ["sair", "MUSE"],
    ["SKI", "SKY"],
    ["SY", "SKY"],
    ["KSY", "SKY"],
  ];

  for (const [text, keyword] of cases) {
    assert.equal(gmrKeywordMatch(text, keyword), false, JSON.stringify({ text, keyword }));
  }
});
import { resolveGmrKeyword } from "../src/lib/manychat-gmr-variants.ts";
test("mantém a palavra da regra e não troca materiais entre reels",()=>{
  assert.equal(resolveGmrKeyword("Mues!",["muse"]),"muse");
  assert.equal(resolveGmrKeyword("SKILL",["skills"]),null);
  assert.equal(resolveGmrKeyword("SKILLS",["skill"]),null);
  assert.equal(resolveGmrKeyword("maquina",["máquina"]),"máquina");
  assert.equal(resolveGmrKeyword("quero o guia NUVEN",["nuvem"]),"nuvem");
  assert.equal(resolveGmrKeyword("MUSE",["nuvem"]),null);
});

test("plural TOKEN no Reel certo, sem disparo por pergunta ou negativa",()=>{
 assert.equal(resolveGmrKeyword("Tokens!",["token"]),"token");
 assert.equal(resolveGmrKeyword("quero tokens",["token"]),"token");
 assert.equal(resolveGmrKeyword("não quero tokens",["token"]),null);
 assert.equal(resolveGmrKeyword("Tokens",["token","tokens"]),"tokens");
 assert.equal(resolveGmrKeyword("Pode enviar?",["token"]),null);
});
