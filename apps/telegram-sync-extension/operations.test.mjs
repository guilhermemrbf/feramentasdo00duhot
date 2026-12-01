import assert from "node:assert/strict";
import test from "node:test";
import { rewriteLinks, topicOf, runTransfer, matchingBackup, managed } from "./operations.mjs";

test("preserva offsets UTF-16, formatação e texto visível dos links", () => {
  const before = { text:"😀 https://antes.test", entities:[
    {_: "messageEntityBold", offset:0, length:2},
    {_: "messageEntityUrl", offset:3, length:18},
  ]};
  const result = rewriteLinks(before, { destination:"https://depois.test", plain:true });
  assert.equal(result.text, before.text);
  assert.deepEqual(result.entities, [
    before.entities[0], {_: "messageEntityTextUrl", offset:3, length:18,url:"https://depois.test"},
  ]);
  assert.deepEqual(rewriteLinks(before,{rules:[{from:"https://antes.test",to:"https://depois.test"}]}),result);
});

test("permissões de escrita, tópicos e proteção são verificáveis sem enviar mensagens", () => {
  assert.equal(topicOf({id:26,raw:{replyTo:{forumTopic:true,replyToTopId:9,replyToMsgId:11}}}),9);
  assert.equal(topicOf({id:26,raw:{replyTo:{replyToMsgId:11}}}),1);
  assert.equal(managed({chatType:"channel",adminRights:{postMessages:true}}, "edit"),false);
  assert.equal(managed({chatType:"channel",adminRights:{postMessages:true}}, "post"),true);
  assert.equal(managed({isCreator:true,hasContentProtection:true},"source"),false);
});

test("a reserva ocorre antes do envio e um resultado incerto bloqueia nova tentativa", async () => {
  const records = new Map();
  const ledger = { get:(key)=>records.get(key), put:(key,value)=>records.set(key,value) };
  await assert.rejects(runTransfer(ledger,"post",async()=>{
    assert.equal(records.get("post").state,"sending");
    throw new Error("timeout");
  }));
  assert.equal(records.get("post").state,"review");
  await assert.rejects(runTransfer(ledger,"post",()=>assert.fail()), /confira/i);
  const sent=await runTransfer(ledger,"try-two",async()=>[31, 32]);
  assert.deepEqual(sent,[31,32]);
  assert.deepEqual(await runTransfer(ledger,"try-two",()=>assert.fail()),sent);
});

test("restauração detecta edição posterior e fotos diferentes", () => {
  const captured={text:"antes",entities:[],media:"photo:3"};
  assert.equal(matchingBackup({...captured},captured),true);
  assert.equal(matchingBackup({...captured,text:"alteração"},captured),false);
  assert.equal(matchingBackup({...captured,media:"photo:4"},captured),false);
});

test("edição confirma o estado atual e restauração não sobrescreve mudanças posteriores", async () => {
  const { applyEdits, snapshot } = await import("./operations.mjs");
  const raw = (text) => ({ raw: { _: "message", message: text, entities: [] } });
  const before = snapshot(raw("original"));
  const after = snapshot(raw("novo"));
  const state = new Map([[1, raw("original")], [2, raw("manual")]]);
  const calls = [];
  const chat = { inputPeer: "canal" };
  const tg = {
    async getMessages(_peer, [id]) { return [state.get(id)]; },
    async editMessage({ message, text }) { calls.push(message); state.set(message, raw(text.text)); },
  };
  const items = [{ id: 1, before, after }, { id: 2, before, after }];
  const options = { checkpoint: async () => {}, report: () => {} };
  await applyEdits(tg, chat, items, { ...options, restore: false });
  await applyEdits(tg, chat, items, { ...options, restore: false });
  assert.deepEqual(calls, [1]);
  await applyEdits(tg, chat, items, { ...options, restore: true });
  assert.deepEqual(calls, [1, 1]);
  assert.equal(state.get(2).raw.message, "manual");
});
