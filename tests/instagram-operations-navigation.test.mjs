import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("a saúde da operação abre somente em Alertas e análises", async () => {
  const route = await readFile(
    new URL("../src/routes/automacao-instagram.tsx", import.meta.url),
    "utf8",
  );
  assert.equal(route.match(/<InstagramOperations\b/g)?.length, 1);
  assert.match(route, /\{tab === "alertas" && \(\s*<InstagramOperations\b/);
  const heading = route.match(/<header className="tool-section-heading[\s\S]*?<\/header>/)?.[0];
  assert.ok(heading);
  assert.doesNotMatch(heading, /Ver fila|Saúde da operação/);
});
