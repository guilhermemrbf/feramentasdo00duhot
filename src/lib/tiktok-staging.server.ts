import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PostkitDatabase } from "./postkit-database";

const bucketName = "postkit-drive-staging";
const mediaPrefix = "/api/social/tiktok/media/";
const lifetimeSeconds = 75 * 60;
const tokenContext = Buffer.from("mousefy:tiktok-drive-staging:v1");
const nonceSize = 12;
const tagSize = 16;

type Options = {
  supabase: SupabaseClient<PostkitDatabase>;
  publicOrigin: string;
  secret: string;
  fetcher?: typeof fetch;
  now?: () => number;
};

function privateResponse(status: number, extraHeaders?: HeadersInit) {
  const headers = new Headers(extraHeaders);
  headers.set("Cache-Control", "private, no-store");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(null, { status, headers });
}

export function createTikTokStaging({
  supabase,
  publicOrigin,
  secret,
  fetcher = fetch,
  now = Date.now,
}: Options) {
  const publicUrl = new URL(publicOrigin);
  if (
    publicUrl.protocol !== "https:" ||
    publicUrl.href !== publicUrl.origin + "/" ||
    Buffer.byteLength(secret) < 32
  ) {
    throw new Error("Configuração inválida para a mídia temporária do TikTok.");
  }

  const verifiedVideoUrlPrefix = publicUrl.origin + mediaPrefix;
  const key = createHash("sha256").update(secret).digest();

  async function stage(input: { body: ReadableStream<Uint8Array> | Blob; contentType: string }) {
    const extension =
      input.contentType === "video/mp4"
        ? "mp4"
        : input.contentType === "video/quicktime"
          ? "mov"
          : null;
    if (!extension) throw new Error("Formato inválido para a mídia temporária do TikTok.");
    const id = randomUUID();
    const path = "tiktok/" + id + "." + extension;
    const bucket = supabase.storage.from(bucketName);
    let registered = false;
    try {
      // The existing Drive cleanup cron removes expired storage entries by path.
      const record = await supabase.from("instagram_drive_staging").insert({ path, post_id: id });
      if (record.error) throw new Error();
      registered = true;
      const uploaded = await bucket.upload(path, input.body, {
        contentType: input.contentType,
        duplex: "half",
        upsert: false,
      });
      if (uploaded.error) throw new Error();
      const expiresAt = now() + lifetimeSeconds * 1_000;
      const signed = await bucket.createSignedUrl(path, lifetimeSeconds);
      if (signed.error || !signed.data?.signedUrl) throw new Error();
      const storageUrl = new URL(signed.data.signedUrl);
      if (
        storageUrl.protocol !== "https:" ||
        storageUrl.username ||
        storageUrl.password ||
        storageUrl.hash ||
        !storageUrl.pathname.endsWith("/object/sign/" + bucketName + "/" + path) ||
        !storageUrl.searchParams.get("token")
      ) {
        throw new Error();
      }

      const nonce = randomBytes(nonceSize);
      const cipher = createCipheriv("aes-256-gcm", key, nonce);
      cipher.setAAD(tokenContext);
      const encrypted = cipher.update(JSON.stringify({ url: storageUrl.href, expiresAt }), "utf8");
      const token = Buffer.concat([nonce, encrypted, cipher.final(), cipher.getAuthTag()]);
      return verifiedVideoUrlPrefix + token.toString("base64url");
    } catch {
      if (registered) {
        try {
          const removed = await bucket.remove([path]);
          if (!removed.error)
            await supabase.from("instagram_drive_staging").delete().eq("path", path);
        } catch {
          // The registered entry stays available for the cleanup cron to retry.
        }
      }
      throw new Error("Não foi possível preparar a mídia temporária do TikTok.");
    }
  }

  async function download(request: Request, token: string) {
    if (request.method !== "GET" && request.method !== "HEAD")
      return privateResponse(405, { Allow: "GET, HEAD" });
    if (token.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(token)) return privateResponse(404);
    let url: string;
    try {
      const bytes = Buffer.from(token, "base64url");
      if (bytes.length <= nonceSize + tagSize || bytes.toString("base64url") !== token)
        return privateResponse(404);
      const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, nonceSize));
      decipher.setAAD(tokenContext);
      decipher.setAuthTag(bytes.subarray(-tagSize));
      const payload = JSON.parse(
        Buffer.concat([
          decipher.update(bytes.subarray(nonceSize, -tagSize)),
          decipher.final(),
        ]).toString("utf8"),
      );
      if (
        typeof payload.url !== "string" ||
        !Number.isSafeInteger(payload.expiresAt) ||
        payload.expiresAt <= now()
      ) {
        return privateResponse(404);
      }
      url = payload.url;
    } catch {
      return privateResponse(404);
    }

    const headers = new Headers({ "Accept-Encoding": "identity" });
    const range = request.headers.get("Range");
    if (range !== null) {
      if (range.length > 64 || !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return privateResponse(416);
      headers.set("Range", range);
    }

    try {
      const upstream = await fetcher(url, {
        method: "GET",
        headers,
        redirect: "error",
        cache: "no-store",
        signal: request.signal,
      });
      const contentRange = upstream.headers.get("Content-Range");
      if (upstream.status === 416) {
        await upstream.body?.cancel();
        return privateResponse(
          416,
          contentRange && /^bytes \*\/\d+$/.test(contentRange)
            ? { "Content-Range": contentRange }
            : undefined,
        );
      }
      const encoding = upstream.headers.get("Content-Encoding");
      const contentType = upstream.headers.get("Content-Type");
      if (
        upstream.redirected ||
        (upstream.status !== 200 && upstream.status !== 206) ||
        (encoding && encoding !== "identity") ||
        (contentType !== "video/mp4" && contentType !== "video/quicktime") ||
        (upstream.status === 206 &&
          (!range || !contentRange || !/^bytes \d+-\d+\/\d+$/.test(contentRange)))
      ) {
        await upstream.body?.cancel();
        return privateResponse(404);
      }

      const outgoing = new Headers({
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "Content-Type": contentType,
        "Accept-Ranges": "bytes",
      });
      const length = upstream.headers.get("Content-Length");
      if (length && /^\d+$/.test(length)) outgoing.set("Content-Length", length);
      if (upstream.status === 206 && contentRange) outgoing.set("Content-Range", contentRange);
      if (request.method === "HEAD") await upstream.body?.cancel();
      return new Response(request.method === "HEAD" ? null : upstream.body, {
        status: upstream.status,
        headers: outgoing,
      });
    } catch {
      return privateResponse(404);
    }
  }

  return { verifiedVideoUrlPrefix, stage, download };
}
