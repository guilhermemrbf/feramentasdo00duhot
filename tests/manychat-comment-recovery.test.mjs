import { test } from "node:test";
import assert from "node:assert/strict";
import { selectRecoveredComments } from "../src/lib/manychat-comment-recovery.server.ts";

const now = Date.parse("2026-12-19T01:00:00Z");
const publishedAt = "2026-12-19T00:00:00Z";
const comment = (id, senderId, text = "MUSE", timestamp = "2026-12-19T00:03:00+0000") => ({
  id,
  senderId,
  text,
  timestamp,
});

function mockDb(replies, queries, save = () => ({ data: [{ id: "inserted" }] })) {
  return {
    from(table) {
      const calls = [];
      queries.push({ table, calls });
      const query = {
        then(resolve) {
          const insert = calls.find(([name]) => name === "upsert");
          return Promise.resolve(insert ? save(insert[1]) : replies[table]).then(resolve);
        },
      };
      for (const method of [
        "select",
        "eq",
        "gt",
        "or",
        "maybeSingle",
        "not",
        "lte",
        "order",
        "limit",
        "in",
        "upsert",
      ]) {
        query[method] = (...args) => {
          calls.push([method, ...args]);
          return query;
        };
      }
      return query;
    },
  };
}

test("recupera uma palavra inteira por pessoa, no intervalo do Reel", () => {
  const selected = selectRecoveredComments(
    [
      comment("10", "a", "Muse", "2026-12-19T00:10:00Z"),
      comment("11", "a", "  ＭＵＳＥ  "),
      comment("12", "b", "não quero MUSE"),
      comment("13", "c", "MUSE! Não"),
      comment("14", "d", "MUSE", "2026-12-18T23:59:00Z"),
      comment("15", "e", "MUSE", "2026-12-19T01:01:00Z"),
      comment("16", "owner"),
    ],
    ["muse"],
    "owner",
    publishedAt,
    now,
    [],
    new Set(),
  );
  assert.deepEqual(
    selected.map(({ id }) => id),
    ["11"],
  );
});

test("preserva opt-out e deduplica webhook pelo comentário e pelo remetente", () => {
  const selected = selectRecoveredComments(
    [comment("11", "a"), comment("12", "b"), comment("13", "c"), comment("14", "d")],
    ["muse"],
    "owner",
    publishedAt,
    now,
    [
      { sender_id: "a", external_comment_id: "10", body: "ＭＵＳＥ" },
      { sender_id: "unexpected", external_comment_id: "12", body: "texto anterior" },
      { sender_id: "d", external_comment_id: "9", body: "outro texto" },
    ],
    new Set(["c"]),
  );
  assert.deepEqual(
    selected.map(({ id }) => id),
    ["14"],
  );
});

test("consulta e enfileira somente o Reel e a conexão autorizados, com as exclusões manuais", async () => {
  const { recoverRecentComments } = await import("../src/lib/manychat-comment-recovery.server.ts");
  const queries = [];
  const mediaId = "18496451350128522";
  const replies = {
    manychat_connections: {
      data: { id: "connection", workspace_id: "workspace", ig_user_id: "owner" },
    },
    gmr_public_reply_accounts: { data: { account_id: "a8f7399a-b8d9-4852-be42-bb30b07b8ae7" } },
    posts: {
      data: [
        { id: "reel", meta_media_id: mediaId, published_at: "2026-12-12T00:00:00Z", scheduled_rules: [{ media_id: mediaId }] },
        { id: "unbound", meta_media_id: "wrong-media", published_at: publishedAt, scheduled_rules: [{ media_id: "different-media" }] },
      ],
    },
    manychat_rules: { data: [{ scheduled_post_id: "reel", media_id: mediaId, keyword: "muse" }] },
    manychat_contacts: { data: [{ sender_id: "opted-out" }] },
    manychat_events: { data: [{ sender_id: "uncertain", external_comment_id: "previous", body: "muse" }] },
  };
  const db = mockDb(replies, queries);
  const result = await recoverRecentComments(
    db,
    async (connection, media) => {
      assert.equal(connection, "connection");
      assert.deepEqual(media, [mediaId]);
      return [
        [
          comment("18162653233516205", "handled-first"),
          comment("18114363434305941", "handled-second"),
          comment("18438427594148938", "handled-second"),
          comment("18163125478508892", "handled-second"),
          comment("17967018063079515", "handled-second"),
          comment("18351560782256353", "handled-second", "MUSE", "2026-12-19T00:32:00Z"),
          comment("old", "old", "MUSE", "2026-12-18T00:59:59Z"),
          comment("boundary", "boundary", "MUSE", "2026-12-18T01:00:00Z"),
          comment("29", "uncertain"),
          comment("24", "opted-out"),
          comment("25", "qualified"),
          comment("26", "during", "MUSE", new Date(now+500).toISOString()),
          comment("27", "future", "MUSE", new Date(now+2000).toISOString()),
        ],
      ];
    },
    now,
    () => now + 1000,
  );
  assert.equal(result, 1);
  assert.ok(
    queries[0].calls.some(
      (call) => call.join("=") === "eq=account_id=a8f7399a-b8d9-4852-be42-bb30b07b8ae7",
    ),
  );
  assert.ok(queries[2].calls.some((call) => call.join("=") === "eq=content_type=reel"));
  assert.ok(!queries[2].calls.some(([method, column]) => method === "gt" && column === "published_at"));
  assert.ok(queries[1].calls.some((call) => call.join("=") === "eq=account_id=a8f7399a-b8d9-4852-be42-bb30b07b8ae7"));
  assert.ok(queries[2].calls.some((call) => call.join("=") === "eq=workspace_id=workspace"));
  assert.ok(queries[2].calls.some((call) => call.join("=") === "eq=scheduled_rules.connection_id=connection"));
  const [, inserted, options] = queries
    .flatMap(({ calls }) => calls)
    .find(([name]) => name === "upsert");
  assert.deepEqual(
    inserted.map(({ external_comment_id }) => external_comment_id),
    ["25", "18351560782256353", "26"],
  );
  assert.equal(inserted[0].event_key, "recovered-comment:" + mediaId + ":qualified");
  assert.deepEqual(options, { ignoreDuplicates: true, onConflict: "connection_id,external_comment_id" });
});

test("uma colisão na recuperação de um remetente preserva os demais comentários", async () => {
  const { recoverRecentComments } = await import("../src/lib/manychat-comment-recovery.server.ts");
  const queries = [];
  const db = mockDb({
    manychat_connections: { data: { id: "connection", workspace_id: "workspace", ig_user_id: "owner" } },
    gmr_public_reply_accounts: { data: { account_id: "account" } },
    posts: { data: [{ id: "reel", meta_media_id: "media", published_at: publishedAt, scheduled_rules: [{ media_id: "media" }] }] },
    manychat_rules: { data: [{ scheduled_post_id: "reel", media_id: "media", keyword: "muse" }] },
    manychat_contacts: { data: [] },
    manychat_events: { data: [] },
  }, queries, (rows) => rows.some((row) => row.sender_id === "racing")
    ? { error: { code: "23505" } }
    : { data: rows.map((row) => ({ id: row.external_comment_id })) });
  assert.equal(await recoverRecentComments(
    db, async () => [[comment("10", "racing"), comment("11", "eligible")]], now,
  ), 1);
  assert.deepEqual(queries.flatMap(({ calls }) => calls.filter(([name]) => name === "upsert")
    .map(([, rows]) => rows.map(({ external_comment_id }) => external_comment_id))), [
    ["10", "11"], ["10"], ["11"],
  ]);
});

test("fallback do Direct retém só comandos válidos recebidos do contato após o envio", async () => {
  const { eligibleRecoveredReplies } =
    await import("../src/lib/manychat-comment-recovery.server.ts");
  const waiting = "2026-12-19T00:10:00Z";
  const reply = (id, text, changes = {}) => ({
    id,
    text,
    senderId: "contact",
    recipientIds: ["owner"],
    timestamp: "2026-12-19T00:30:00+0000",
    ...changes,
  });
  const messages = [
    reply("want", "  QUERO RECEBER  "),
    reply("check", "Já segui"),
    reply("optout", "PARAR!"),
    reply("alien", "Quero receber", { senderId: "third-party" }),
    reply("outbound", "Já segui", { senderId: "owner", recipientIds: ["contact"] }),
    reply("other-inbox", "Já segui", { recipientIds: ["third-party"] }),
    reply("earlier", "PARAR", { timestamp: waiting }),
    reply("future", "PARAR", { timestamp: "2026-12-19T01:00:01Z" }),
    reply("unrelated", "Oi, já segui ontem"),
    reply("unknown", "GMR_WANT"),
  ];
  assert.deepEqual(
    eligibleRecoveredReplies(messages, "contact", "owner", waiting, now).map(({ id }) => id),
    ["want", "check", "optout"],
  );
});
test("rotação cobre três pares sem exceder três consultas por rodada", async()=>{
 const {rotateReels}=await import("../src/lib/manychat-comment-recovery.server.ts");
 const reels=[1,2,3,4,5,6];
 const rounds=[0,15000,30000].map(t=>rotateReels(reels,t));
 assert.deepEqual(new Set(rounds.flat()),new Set(reels));
 assert.ok(rounds.every(r=>r[0]===1&&r.length===3));
});

test("o fallback do Direct usa a conexão e o destinatário da segunda conta", async () => {
  const { recoverDirectReplies, secondAccountId } =
    await import("../src/lib/manychat-comment-recovery.server.ts");
  const queries = [];
  const waiting = "2026-12-19T00:10:00Z";
  const guide = "https://example.com/guia";
  const confirmed = {
    sender_id: "sender", rule_id: "rule", event_key: "comment:12345",
    media_id: "media", message_id: "accepted-123", occurred_at: publishedAt, response_url: guide,
  };
  const db = mockDb({
    manychat_connections: { data: { id: "new-connection", workspace_id: "workspace", ig_user_id: "new-owner" } },
    manychat_contacts: { data: [
      { sender_id: "sender", waiting_rule: "rule", waiting_since: waiting, waiting_url: guide },
      { sender_id: "unconfirmed", waiting_rule: "rule", waiting_since: waiting, waiting_url: guide },
      { sender_id: "wrong-reel", waiting_rule: "rule", waiting_since: waiting, waiting_url: guide },
    ] },
    manychat_events: { data: [
      // This later accepted private reply belongs to a different Reel.
      { ...confirmed, rule_id: "unrelated-direct-rule", media_id: "other-reel",
        event_key: "comment:23456", occurred_at: "2026-12-19T00:15:00Z" },
      confirmed,
      { ...confirmed, sender_id: "unconfirmed", message_id: null },
      { ...confirmed, sender_id: "wrong-reel", media_id: "different-media" },
    ] },
    manychat_rules: { data: [{ id: "rule", updated_at: publishedAt, media_id: "media" }] },
  }, queries);
  const result = await recoverDirectReplies(db, async (connection, sender) => {
    assert.equal(connection, "new-connection");
    assert.equal(sender, "sender");
    const click = { senderId: sender, text: "Quero receber", timestamp: "2026-12-19T00:22:00Z" };
    return [
      { ...click, id: "right", recipientIds: ["new-owner"] },
      { ...click, id: "wrong", recipientIds: ["old-owner"] },
    ];
  }, now, () => now, secondAccountId);
  assert.equal(result, 1);
  assert.ok(queries[0].calls.some(([method, field, value]) =>
    method === "eq" && field === "account_id" && value === secondAccountId));
  assert.ok(queries[0].calls.some(([method, field, value]) =>
    method === "eq" && field === "instagram_accounts.username" && value === "iaguimr__"));
  for (const { calls } of queries.slice(1, -1)) {
    assert.ok(calls.some(([method, field, value]) =>
      method === "eq" && field === "connection_id" && value === "new-connection"));
  }
  const [, rows, options] = queries.at(-1).calls.find(([method]) => method === "upsert");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].connection_id, "new-connection");
  assert.equal(rows[0].rule_id, "rule");
  assert.equal(rows[0].body, "Quero receber");
  assert.deepEqual(options, { ignoreDuplicates: true, onConflict: "connection_id,event_key" });
});

test("consulta antiga fica bloqueada quando o perfil não autorizou a recuperação", async () => {
  const { recoverRecentComments, recoveryAccounts } =
    await import("../src/lib/manychat-comment-recovery.server.ts");
  const accountId = "cf1bbbbe-2394-4885-8661-7982441b3c40";
  assert.ok(recoveryAccounts.includes(accountId));
  const queries = [];
  const db = mockDb({
    manychat_connections: { data: { id: "new-connection", workspace_id: "workspace", ig_user_id: "new-owner" } },
    gmr_public_reply_accounts: { data: null },
  }, queries);
  const count = await recoverRecentComments(db, () => assert.fail("Graph não deve ser consultada"), now, () => now, accountId);
  assert.equal(count, 0);
  assert.deepEqual(queries.map(({ table }) => table), ["manychat_connections", "gmr_public_reply_accounts"]);
  assert.ok(queries[0].calls.some(([method, field, value]) =>
    method === "eq" && field === "account_id" && value === accountId));
  assert.ok(queries[0].calls.some(([method, field, value]) =>
    method === "eq" && field === "instagram_accounts.username" && value === "iaguimr_"));
});

test("sem grant direto preserva a view autorizada anterior, sem ampliar a leitura", async () => {
  const { recoverRecentComments, secondAccountId } = await import("../src/lib/manychat-comment-recovery.server.ts");
  const queries = [];
  const db = mockDb({
    manychat_connections: {data:{id:"connection",workspace_id:"space",ig_user_id:"owner"}},
    gmr_public_reply_accounts: {data:null,error:{code:"42501"}},
    manychat_gmr_recent_reels: {data:[]},
  }, queries);
  assert.equal(await recoverRecentComments(db,()=>assert.fail("sem mídia"),now,()=>now,secondAccountId),0);
  assert.equal(queries.at(-1).table,"manychat_gmr_recent_reels");
  assert.ok(queries.at(-1).calls.some(([m,k,v])=>m==="eq"&&k==="instagram_account_id"&&v===secondAccountId));
});
