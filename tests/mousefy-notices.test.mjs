import assert from "node:assert/strict";
import test from "node:test";
import { mousefyNoticePayload } from "../src/lib/sales-push.ts";

test("avisos de reposição mostram a conta e distinguem Drive de Stories", () => {
  const notice = { module: "automatic_post", username: "perfil" };
  const drive = mousefyNoticePayload("1", { ...notice, type: "reel_drive_empty" });
  const reels = mousefyNoticePayload("2", { ...notice, type: "reel_queue_empty" });
  const story = mousefyNoticePayload("3", { ...notice, type: "story_queue_empty" });
  assert.match(drive.body, /@perfil.*Google Drive/);
  assert.match(reels.body, /@perfil.*agende/i);
  assert.match(story.body, /@perfil.*Stories/);
  assert.equal(story.kind, "automatic_story");
});

test("Automatic Post names the account and distinguishes a reminder from a published Story", () => {
  assert.match(
    mousefyNoticePayload("1", { module: "automatic_post", type: "story_due", username: "perfil" })
      .title,
    /horário/,
  );
  assert.match(
    mousefyNoticePayload("1", { module: "automatic_post", type: "story_done", username: "perfil" })
      .body,
    /@perfil/,
  );
  assert.match(
    mousefyNoticePayload("1", {
      module: "automatic_post",
      type: "reel",
      username: "perfil",
      count: 5001,
    }).body,
    /5\.001/,
  );
});

test("reports use creative lunch wording only when a positive recorded profit is available", () => {
  const lunch = { module: "report", style: "creative", hour: 12 };
  assert.match(mousefyNoticePayload("1", { ...lunch, profit: 15000 }).body, /almoço/);
  assert.doesNotMatch(mousefyNoticePayload("1", { ...lunch, profit: -100 }).body, /parabéns/i);
  assert.match(mousefyNoticePayload("1", { ...lunch, profit: null }).body, /indisponível/);
});

test("alerts distinguish a failed post from an ambiguous publication", () => {
  const account = { module: "automatic_post", username: "perfil" };
  assert.match(
    mousefyNoticePayload("1", { ...account, type: "publish_failed" }).title,
    /com falha/,
  );
  assert.match(
    mousefyNoticePayload("2", { ...account, type: "publish_review" }).body,
    /antes de tentar publicar novamente/,
  );
});

const reelNotice = {
  module: "automatic_post",
  username: "perfil",
  contentType: "reel",
  postId: "12345678-0000-4000-8000-000000000001",
};

test("rescheduled Reel shows the next confirmed attempt in its own time zone", () => {
  const retry = {
    ...reelNotice,
    type: "publish_rescheduled",
    nextAttemptAt: "2026-12-26T12:00:00.000Z",
    timezone: "America/Sao_Paulo",
    retryAttempt: 2,
  };
  const notice = mousefyNoticePayload("retry", retry);
  assert.equal(notice.title, "Reel reagendado");
  assert.match(notice.body, /@perfil · Reel #12345678.*Tentativa automática 2.*26\/12\/2026.*09:00/);
  assert.equal(notice.kind, "automatic_rescheduled");
  assert.doesNotMatch(
    mousefyNoticePayload("invalid", { ...retry, timezone: "Invalid/Zone" }).body,
    /09:00|Invalid/,
  );
  const exhausted = mousefyNoticePayload("exhausted", {
    ...reelNotice,
    type: "publish_failed",
    errorCode: "meta_limit_retries_exhausted",
  });
  assert.equal(exhausted.title, "Reel com falha definitiva");
  assert.match(exhausted.body, /limite de tentativas automáticas foi atingido/);
  assert.equal(exhausted.tag, notice.tag);
});

test("Reel push identifies the account and post with the confirmed outcome", () => {
  const published = mousefyNoticePayload("job", { ...reelNotice, type: "publish_done" });
  assert.equal(published.title, "Reel publicado");
  assert.match(published.body, /@perfil · Reel #12345678.*Automatic Post/);
  assert.equal(published.kind, "automatic_publication");
});

test("Reel failure uses the Meta reason even when HTTP 403 was returned", () => {
  const notice = { ...reelNotice, type: "publish_failed", errorCode: "meta_403_4_0" };
  const first = mousefyNoticePayload("job-one", notice);
  assert.match(first.body, /@perfil · Reel #12345678.*limite/i);
  assert.doesNotMatch(first.body, /permiss|restri|reconect/i);
  assert.equal(first.kind, "automatic_publication");
  assert.equal(first.tag, mousefyNoticePayload("job-two", notice).tag);
  assert.notEqual(
    first.tag,
    mousefyNoticePayload("job-three", {
      ...notice,
      postId: "12345679-0000-4000-8000-000000000001",
    }).tag,
  );
});

test("publication notices safely explain Drive errors and ambiguous outcomes", () => {
  const failure = { ...reelNotice, type: "publish_failed" };
  const review = { ...reelNotice, type: "publish_review" };
  assert.match(
    mousefyNoticePayload("drive", { ...failure, errorCode: "drive_changed" }).body,
    /Google Drive.*Atualize a biblioteca/,
  );
  assert.match(
    mousefyNoticePayload("review", { ...review, errorCode: "container_already_published" }).body,
    /informou que o conteúdo já foi publicado.*antes de tentar publicar novamente/,
  );
  const unsafe = mousefyNoticePayload("unsafe", {
    ...failure,
    errorCode: "raw provider response, token=private",
    postId: "https://example.com/private",
  });
  assert.match(unsafe.body, /causa não foi identificada/);
  assert.doesNotMatch(JSON.stringify(unsafe), /private|token|provider response/);
});

test("operational pushes point to alerts and explain the missing metrics permission", () => {
  const account = { module: "automatic_post", username: "perfil" };
  const permission = mousefyNoticePayload("1", { ...account, type: "permission" });
  assert.match(permission.body, /permissão para consultar as métricas de @perfil/);
  for (const type of ["permission", "reconnect", "publish_failed", "publish_review"]) {
    assert.equal(mousefyNoticePayload("2", { ...account, type }).kind, "automatic_alert");
  }
  assert.equal(mousefyNoticePayload("3", { ...account, type: "followers" }).kind, "automatic_post");
  assert.equal(
    mousefyNoticePayload("4", { ...account, type: "story_done" }).kind,
    "automatic_story",
  );
});

test("security push identifies an unusual admin login without disclosing network data", () => {
  const push = mousefyNoticePayload("job", { module: "security", type: "unusual_admin_login" });
  assert.equal(push.kind, "security_login");
  assert.match(push.title, /administrativo/);
  assert.match(push.body, /navegador e uma rede diferentes/);
});

test("completed Story batches expose repeat and new-lot actions", () => {
  const notice = mousefyNoticePayload("job", {
    module: "automatic_post",
    type: "story_queue_empty",
    username: "perfil",
    programId: "00000000-0000-4000-8000-000000000001",
    accountId: "00000000-0000-4000-8000-000000000002",
    workspaceId: "00000000-0000-4000-8000-000000000003",
  });
  assert.match(notice.title, /lote.*Stories.*acabou/i);
  assert.deepEqual(
    notice.actions.map((action) => action.action),
    ["repeat_story_batch", "new_story_batch"],
  );
  assert.equal(notice.programId, "00000000-0000-4000-8000-000000000001");
});
