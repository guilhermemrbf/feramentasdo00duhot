import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("Automatic Post agenda Reels sem configurar nem enviar regras do Direct", () => {
  const route = readFileSync(new URL("../src/routes/automacao-instagram.tsx", import.meta.url), "utf8");
  assert.match(route, /schedule_reviewed_instagram_reels/);
  assert.doesNotMatch(route, /schedule_reviewed_reels_with_direct|directBatch|directKeyword|sharedDirect|reel-schedule-direct|Material no Direct|Materiais em lote|Mousefy Direct/);
  assert.doesNotMatch(route, /\bdirect\s*:/);
});
