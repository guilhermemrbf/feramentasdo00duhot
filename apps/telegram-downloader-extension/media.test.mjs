import test from "node:test";
import assert from "node:assert/strict";
import { classify, readExport } from "./media.mjs";

const file = (name) => ({ kind: "file", name });
const folder = (name, ...children) => ({
  kind: "directory", name, async *values() { yield* children; },
});

test("classifica mídia exportada e deixa metadados e miniaturas de fora", () => {
  assert.equal(classify(file("filme.mp4"), ["files"]), "video");
  assert.equal(classify(file("voice.ogg"), ["voice_messages"]), "voice");
  assert.equal(classify(file("foto_thumb.jpg"), ["photos"]), null);
  assert.equal(classify(file("result.json"), ["ChatExport"]), null);
});

test("preserva origens e resolve nomes equivalentes sem criar caminhos inseguros", async () => {
  const exported = folder("ChatExport", file("messages.html"), folder("chats", folder("chat_01",
    folder("video_files", file("clip.mp4"), file("CLIP.MP4")),
    folder("photos", file("CON.jpg")))));
  const entries = await readExport(exported);
  assert.deepEqual(entries.map(({ entry }) => entry), [
    "Vídeos/chats/chat_01/clip.mp4",
    "Vídeos/chats/chat_01/2-CLIP.MP4",
    "Fotos/chats/chat_01/_CON.jpg",
  ]);
  await assert.rejects(readExport(exported, AbortSignal.abort()), { name: "AbortError" });
});
