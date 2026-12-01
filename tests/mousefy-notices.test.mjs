import assert from "node:assert/strict";
import test from "node:test";
import { mousefyNoticePayload } from "../src/lib/sales-push.ts";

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
