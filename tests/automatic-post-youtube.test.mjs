import assert from "node:assert/strict";
import { test } from "node:test";
import {
  scheduleYouTubeShort,
  YouTubeUploadError,
} from "../src/lib/automatic-post-youtube.server.ts";

const publishAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
const video = new Blob(["video"], { type: "video/mp4" });
const input = {
  accessToken: "fake-access-token",
  title: "   Demonstração   ",
  description: "Descrição",
  publishAt,
  video,
  selfDeclaredMadeForKids: false,
};
const session = "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=fake-id";
const startUpload = () => new Response(null, { headers: { Location: session } });

test("inicia upload resumível e confirma horário e privacidade no recurso retornado", async () => {
  const calls = [];
  const id = "video-id";
  const result = await scheduleYouTubeShort(input, async (url, options) => {
    calls.push([url, options]);
    if (calls.length === 1) return startUpload();

    return Response.json({ id, status: { privacyStatus: "private", publishAt } });
  });

  assert.deepEqual(result, { videoId: id, publishAt });
  assert.equal(calls.length, 2);
  const [endpoint, initiation] = calls[0];
  assert.equal(endpoint.origin, "https://www.googleapis.com");
  assert.equal(endpoint.pathname, "/upload/youtube/v3/videos");
  assert.equal(endpoint.searchParams.get("uploadType"), "resumable");
  assert.equal(endpoint.searchParams.get("part"), "snippet,status");
  assert.equal(initiation.method, "POST");
  assert.equal(initiation.headers["X-Upload-Content-Length"], String(video.size));
  assert.equal(initiation.headers["X-Upload-Content-Type"], video.type);
  assert.deepEqual(JSON.parse(initiation.body), {
    snippet: { title: "Demonstração", description: "Descrição", categoryId: "22" },
    status: { privacyStatus: "private", publishAt, selfDeclaredMadeForKids: false },
  });
  const [uploadSession, upload] = calls[1];
  assert.equal(uploadSession.href, session);
  assert.equal(upload.method, "PUT");
  assert.equal(upload.redirect, "manual");
  assert.equal(upload.headers.Authorization, "Bearer fake-access-token");
  assert.equal(upload.headers["Content-Length"], String(video.size));
  assert.equal(upload.body, video);
});

test("rejeita data passada, data sem fuso e arquivo vazio sem chamar a API", async () => {
  const invalidInputs = [
    { publishAt: "2000-01-01T00:00:00Z" },
    { publishAt: publishAt.slice(0, -1) },
    { video: new Blob([], { type: "video/mp4" }) },
  ];
  for (const patch of invalidInputs) {
    await assert.rejects(scheduleYouTubeShort({ ...input, ...patch }, () => assert.fail()), TypeError);
  }
});

test("bloqueia o envio de token ou mídia para o endereço enviado por outro domínio", async () => {
  let calls = 0;
  await assert.rejects(
    scheduleYouTubeShort(input, async () => {
      calls++;
      return new Response(null, {
        headers: { Location: "https://example.invalid/upload/youtube/v3/videos?upload_id=test" },
      });
    }),
    { stage: "initiation", outcome: "rejected" },
  );
  assert.equal(calls, 1);
});

test("não repete o PUT nem abre outra sessão quando o resultado do envio é incerto", async () => {
  for (const response of [
    async () => { throw new Error("connection lost"); },
    async () => new Response(null, { status: 503 }),
    async () => new Response(null, { status: 308 }),
  ]) {
    let calls = 0;
    await assert.rejects(
      scheduleYouTubeShort(input, async () => (++calls === 1 ? startUpload() : response())),
      (error) => error instanceof YouTubeUploadError &&
        error.stage === "upload" && error.outcome === "ambiguous",
    );
    assert.equal(calls, 2);
  }
});

test("preserva o ID para conciliação se a API não confirmar o agendamento", async () => {
  let calls = 0;
  await assert.rejects(
    scheduleYouTubeShort(input, async () => (
      ++calls === 1 ? startUpload() : Response.json({ id: "private-video", status: { privacyStatus: "private" } })
    )),
    { stage: "upload", outcome: "ambiguous", videoId: "private-video" },
  );
  assert.equal(calls, 2);
});

test("envia o teste permanentemente privado sem horário público nem notificação", async () => {
  let calls = 0;
  const result = await scheduleYouTubeShort(
    { ...input, privacyStatus: "private", publishAt: "2000-01-01T00:00:00Z" },
    async (url, init) => {
      if (++calls === 1) {
        assert.equal(url.searchParams.get("notifySubscribers"), "false");
        assert.deepEqual(JSON.parse(init.body).status, {
          privacyStatus: "private",
          selfDeclaredMadeForKids: false,
        });
        return startUpload();
      }
      return Response.json({ id: "private-video", status: { privacyStatus: "private" } });
    },
  );
  assert.equal(calls, 2);
  assert.deepEqual(result, { videoId: "private-video" });
});
