import test from "node:test";
import assert from "node:assert/strict";
import { categoryFor, conversationKey, isDownloadAction } from "./web-download-core.mjs";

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

test("a identidade Web A ignora a âncora de mensagem e diferencia tópicos", () => {
  const key = (hash) => conversationKey(new URL("https://web.telegram.org/a/" + hash));
  assert.ok(key("#-10099_42"));
  assert.equal(key("#-10099_42"), key("#-10099_42_thread?message=40"));
  assert.notEqual(key("#-10099_42"), key("#-10099_43"));
  assert.notEqual(key("#-10099_42"), key("#-10098_42"));
  assert.notEqual(key("#-10099"), key("#-10099_pinned"));
  assert.equal(key("#tgWebAuthToken=not-a-session"),null);
});

test("a identidade Web K aceita rotas equivalentes e distingue tópicos e comentários", () => {
  const key = (suffix) => conversationKey(new URL("https://web.telegram.org/k/" + suffix));
  assert.ok(key("#-10099?thread=42"));
  assert.equal(key("#-10099?thread=42"), key("#/im?p=-10099&thread=42&message=40"));
  assert.notEqual(key("#-10099?thread=42"), key("#-10099?thread=43"));
  assert.notEqual(key("#-10099?thread=42"), key("#-10099?thread=42&comment=50"));
  assert.notEqual(key("#-10099?thread=42"), key("?account=2#-10099?thread=42"));
});
