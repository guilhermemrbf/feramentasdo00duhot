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
test("encaminhamento permite origem que a conta pode ler e destino em que é membro com permissão", () => {
  assert.equal(managed({chatType:"channel",isMember:true}, "source"), true);
  assert.equal(managed({chatType:"group",isMember:true}, "post"), true);
  assert.equal(managed({chatType:"supergroup",isMember:true,permissions:{canSendMessages:false}}, "post"), false);
  assert.equal(managed({chatType:"group",isMember:false}, "post"), false);
  assert.equal(managed({chatType:"channel",isMember:true}, "post"), false);
  assert.equal(managed({chatType:"channel",isMember:true}, "edit"), false);
});

test("a origem do Web só vem de um grupo ou canal identificado no Telegram oficial", async () => {
  const { telegramWebSelection } = await import("./connection.mjs");
  const channels = new Map([["-10041", {username:"MinhaOrigem"}]]);
  assert.equal(telegramWebSelection("https://web.telegram.org/k/#-10041", channels)?.peerId, "-10041");
  assert.equal(telegramWebSelection("https://web.telegram.org/a/#@minhaorigem", channels)?.peerId, "-10041");
  assert.equal(telegramWebSelection("https://web.telegram.org.evil.test/k/#-10041", channels), null);
  assert.equal(telegramWebSelection("https://web.telegram.org/k/#-10099", channels), null);
});
test("o ícone abre o painel antes de procurar ou criar a aba do Telegram Web", async () => {
  const { readFile } = await import("node:fs/promises");
  const { runInNewContext } = await import("node:vm");
  const program = await readFile(new URL("./background.js", import.meta.url), "utf8");
  let click;
  const events = [];
  runInNewContext(program, { console, chrome: {
    action:{ onClicked:{addListener(fn) { click = fn; }}},
    sidePanel:{async open({windowId}) { events.push(["panel", windowId]); }},
    tabs:{
      async query({windowId,url}) { events.push(["query",windowId,url]); return [{id:33}]; },
      async update(id) { events.push(["focus",id]); },
      async create() { assert.fail("a aba existente deve ser reutilizada"); },
    },
  }});
  click({windowId:5,url:"https://example.test/"});
  await new Promise((done) => setImmediate(done));
  assert.deepEqual(events, [["panel",5],["query",5,"https://web.telegram.org/*"],["focus",33]]);
  events.length = 0;
  click({windowId:5,url:"https://web.telegram.org/k/#-10041"});
  await new Promise((done) => setImmediate(done));
  assert.deepEqual(events,[["panel",5]]);
});
test("a conversa em um tópico do Telegram Web A resolve o grupo e a origem é explícita", async () => {
  const { telegramWebSelection } = await import("./connection.mjs");
  const peers = new Map([["-10041", {username:"minhaorigem", isForum:true}]]);
  assert.deepEqual(telegramWebSelection("https://web.telegram.org/a/#-10041_42", peers),
    {peerId:"-10041", topic:42});
  assert.deepEqual(telegramWebSelection("https://web.telegram.org/a/#-10041_42_pinned", peers),
    {peerId:"-10041", topic:42});
  assert.deepEqual(telegramWebSelection("https://web.telegram.org/a/#-10041_scheduled", peers),
    {peerId:"-10041", topic:undefined});
  assert.equal(telegramWebSelection("https://web.telegram.org/a/#-10041_any", peers), null);
  assert.equal(telegramWebSelection("https://web.telegram.org/a/#-10041_42?tgWebAuthToken=secret", peers), null);
  assert.equal(telegramWebSelection("https://web.telegram.org/a/#10041_42", peers), null);
});

test("identifica o tópico no Web K sem tratar âncora de mensagem como troca de origem", async () => {
  const { telegramWebSelection } = await import("./connection.mjs");
  const peers = new Map([["-10041", { username: "minhaorigem", isForum: true }]]);
  assert.deepEqual(telegramWebSelection("https://web.telegram.org/k/#-10041?thread=42&message=85", peers),
    { peerId: "-10041", topic: 42 });
  assert.deepEqual(telegramWebSelection("https://web.telegram.org/k/#/im?p=@minhaorigem&thread=43", peers),
    { peerId: "-10041", topic: 43 });
  assert.equal(telegramWebSelection("https://web.telegram.org/k/#-10041?thread=42&comment=50", peers), null);
});
