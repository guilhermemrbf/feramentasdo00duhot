import test from "node:test";
import assert from "node:assert/strict";
import { categoryFor, isDownloadAction } from "./web-download-core.mjs";

test("distingue áudio, voz, vídeo, foto e arquivos sem ler o texto da conversa", () => {
  assert.equal(categoryFor(["VoiceMessage"]), "voice");
  assert.equal(categoryFor(["audio-element"]), "audio");
  assert.equal(categoryFor(["video-player"]), "video");
  assert.equal(categoryFor(["media-photo"]), "photo");
  assert.equal(categoryFor(["File"]), "document");
  assert.equal(categoryFor(["text-content"]), "other");
});
test("o botão precisa ser uma ação nativa de download e jamais cancelar outra transferência", () => {
  assert.equal(isDownloadAction("Baixar"), true);
  assert.equal(isDownloadAction("Download media"), true);
  assert.equal(isDownloadAction("Cancelar download"), false);
  assert.equal(isDownloadAction("Forward"), false);
});
