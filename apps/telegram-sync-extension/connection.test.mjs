import test from "node:test";
import assert from "node:assert/strict";
import { validateConnection, summarizeDialog } from "./connection.mjs";

test("only valid credentials are accepted without exposing their values in errors", () => {
  const license = "mfy_tg_" + "a".repeat(43);
  const apiHash = "a".repeat(32);
  assert.deepEqual(validateConnection({apiId:"123", apiHash, license}), {apiId:123, apiHash, license});
  assert.throws(() => validateConnection({apiId:"1e3", apiHash, license}), /API ID/);
  assert.throws(() => validateConnection({apiId:"123", apiHash:"wrong", license}), /API Hash/);
  assert.throws(() => validateConnection({apiId:"123", apiHash, license:"wrong"}), /licença/i);
});

test("dialog results exclude direct messages and retain the exact identity of a channel", () => {
  assert.equal(summarizeDialog({peer:{type:"user", id:1}}), null);
  assert.deepEqual(summarizeDialog({peer:{type:"chat", id:-100123, title:"Meu canal", chatType:"channel"}}),
    {id:"-100123", title:"Meu canal", type:"Canal"});
});
import { downloadInfo } from "./media.mjs";

test("download allows ordinary media and rejects protected and temporary messages", () => {
  const message = {id:9, raw:{media:{_:"messageMediaDocument"}},
    media:{type:"video", fileName:"../teste.mp4", fileSize:1024, mimeType:"video/mp4"}};
  assert.equal(downloadInfo(message).filename, "9-.._teste.mp4");
  assert.equal(downloadInfo({...message,isContentProtected:true}), null);
  assert.equal(downloadInfo({...message,raw:{media:{_:"messageMediaDocument",ttlSeconds:5}}}), null);
  assert.equal(downloadInfo({...message,raw:{media:{_:"messageMediaPaidMedia"}}}), null);
  assert.equal(downloadInfo({...message,media:{...message.media,fileSize:51*1024*1024}}), null);
});
