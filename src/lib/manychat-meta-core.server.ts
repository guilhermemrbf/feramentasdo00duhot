import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { safeManychatLink } from "./manychat-rules.ts";
import { z } from "zod";

export const permissions = [
  "instagram_business_basic",
  "instagram_business_manage_comments",
  "instagram_business_manage_messages",
];
export const unifiedPermissions = [
  "instagram_basic",
  "instagram_manage_comments",
  "instagram_manage_messages",
];
export type GraphHost = "graph.instagram.com" | "graph.facebook.com";
export const fields = ["comments", "messages", "messaging_postbacks"];
export const id = z.string().regex(/^\d{1,32}$/);
export const digest = (input: string) => createHash("sha256").update(input).digest("hex");

export class MetaError extends Error {
  readonly kind: "retry" | "permanent" | "uncertain";
  readonly reason: string;
  readonly retryAfter?: number;
  constructor(
    message: string,
    kind: "retry" | "permanent" | "uncertain" = "permanent",
    reason = "error",
    retryAfter?: number,
  ) {
    super(message);
    this.kind = kind;
    this.reason = reason;
    this.retryAfter = retryAfter;
  }
}

export function challenge(params: URLSearchParams, token: string) {
  const key = params.get("hub.verify_token");
  if (!key || !token || params.get("hub.mode") !== "subscribe") return null;
  return timingSafeEqual(Buffer.from(digest(key)), Buffer.from(digest(token)))
    ? params.get("hub.challenge")
    : null;
}

export function signMatches(raw: Buffer, signature: string | null, secret: string) {
  return (
    !!secret &&
    !!signature &&
    /^sha256=[0-9a-f]{64}$/i.test(signature) &&
    timingSafeEqual(
      Buffer.from(signature.slice(7), "hex"),
      createHmac("sha256", secret).update(raw).digest(),
    )
  );
}

function configError(): never {
  throw new MetaError("A integração do Instagram precisa ser configurada.", "permanent", "config");
}
const when = z
  .number()
  .int()
  .positive()
  .transform((n) => (n < 1e11 ? n * 1000 : n))
  .refine((n) => n <= Date.now() + 60000)
  .transform((n) => new Date(n).toISOString());
const text = z
  .string()
  .max(8192)
  .refine((s) => !s.includes("\0"));
const change = z.object({ field: z.string(), value: z.unknown() });
const comment = z.object({
  id,
  from: z.object({ id, username: z.string().max(100).optional() }),
  text,
  media: z.object({ id, media_product_type: z.string().optional() }),
});
const messaging = z.object({
  sender: z.object({ id }),
  recipient: z.object({ id }),
  timestamp: when,
  message: z
    .object({
      mid: text,
      text: text.optional(),
      is_echo: z.boolean().optional(),
      is_self: z.boolean().optional(),
      is_deleted: z.boolean().optional(),
      is_unsupported: z.boolean().optional(),
      admin_text: z.unknown().optional(),
      referral: z.unknown().optional(),
      reply_to: z.object({ story: z.object({ id }).optional() }).optional(),
      quick_reply: z.object({ payload: text }).optional(),
      attachments: z.array(z.object({ type: z.string() })).optional(),
    })
    .optional(),
  is_self: z.boolean().optional(),
  postback: z.object({ mid: text, title: text.optional(), payload: text }).optional(),
});
const envelope = z.object({
  object: z.literal("instagram"),
  entry: z
    .array(
      z.object({
        id,
        time: when.optional(),
        field: z.string().optional(),
        value: z.unknown().optional(),
        changes: z.array(change).optional(),
        messaging: z.array(z.unknown()).optional(),
      }),
    )
    .min(1)
    .max(1000),
});
export type Received = {
  account: string;
  key: string;
  kind: "comment" | "message";
  sender: string;
  username?: string;
  text: string;
  mediaId?: string;
  commentId?: string;
  occurredAt: string;
};

export function normalizedEvents(payload: unknown): Received[] {
  const unique = new Map<string, Received>();
  function add(e: Received) {
    if (e.account !== e.sender && !unique.has(e.account + ":" + e.key))
      unique.set(e.account + ":" + e.key, e);
  }
  for (const batch of z
    .array(envelope)
    .min(1)
    .max(1000)
    .parse(Array.isArray(payload) ? payload : [payload])) {
    for (const entry of batch.entry) {
      const account = entry.id;
      for (const ch of entry.changes ?? [entry]) {
        if (ch.field !== "comments" || !entry.time) continue;
        for (const raw of Array.isArray(ch.value) ? ch.value : [ch.value]) {
          const c = comment.safeParse(raw).data;
          if (
            !c ||
            (c.media.media_product_type && !["REELS", "FEED"].includes(c.media.media_product_type))
          )
            continue;
          add({
            account,
            key: "comment:" + c.id,
            kind: "comment",
            sender: c.from.id,
            username: c.from.username,
            text: c.text,
            mediaId: c.media.id,
            commentId: c.id,
            occurredAt: entry.time,
          });
        }
      }
      const received = (entry.changes ?? [entry])
        .filter((ch) => ch.field === "messaging_postbacks" || ch.field === "messages")
        .flatMap((ch) => (Array.isArray(ch.value) ? ch.value : [ch.value]));
      for (const raw of [...(entry.messaging ?? []), ...received]) {
        const item = messaging.safeParse(raw).data;
        if (!item || item.recipient.id !== account) continue;
        const m = item.message;
        const common = { account, sender: item.sender.id, occurredAt: item.timestamp };

        if (item.is_self) continue;
        if (!m && item.postback && ["GMR_WANT", "GMR_CHECK"].includes(item.postback.payload)) {
          add({
            ...common,
            key: "message:" + digest(item.postback.mid),
            kind: "message",
            text: item.postback.payload,
          });
          continue;
        }
        if (
          !m?.mid ||
          m.is_echo ||
          m.is_self ||
          m.is_deleted ||
          m.is_unsupported ||
          m.admin_text ||
          m.referral
        )
          continue;
        const story = m.reply_to?.story;
        const mention = m.attachments?.some((a) => a.type === "story_mention");
        const body = m.text || m.quick_reply?.payload;
        if (!body?.trim() || mention) continue;
        add({
          ...common,
          key: "message:" + digest(m.mid),
          kind: "message",
          text: body,
          mediaId: story?.id,
        });
      }
    }
  }
  return [...unique.values()];
}

type Config = { client_id: string; client_secret: string; redirect_uri: string };
export function consent(
  state: string,
  { client_id, redirect_uri }: Pick<Config, "client_id" | "redirect_uri">,
) {
  const url = new URL("https://www.instagram.com/oauth/authorize");
  url.search = new URLSearchParams({
    client_id,
    redirect_uri,
    scope: permissions.join(","),
    response_type: "code",
    enable_fb_login: "false",
    force_reauth: "true",
    state,
  }).toString();
  return url;
}

export async function graphRequest(
  url: URL,
  init: RequestInit = {},
  sending = false,
): Promise<unknown> {
  if (
    ![
      "https://graph.instagram.com",
      "https://api.instagram.com",
      "https://graph.facebook.com",
    ].includes(url.origin)
  )
    configError();
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(url, {
      ...init,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    data = await response.json().catch(() => null);
  } catch {
    throw new MetaError("Conexão com a Meta interrompida.", sending ? "uncertain" : "retry");
  }
  const err = z
    .object({
      error: z.object({
        code: z.number().optional(),
        error_subcode: z.number().optional(),
        is_transient: z.boolean().optional(),
      }),
    })
    .safeParse(data).data?.error;
  if (sending && (!response.ok || err)) {
    // Keep provider diagnostics free of tokens, IDs, request bodies and provider messages.
    console.warn("MiniChat Graph envio", response.status, err?.code ?? 0, err?.error_subcode ?? 0);
  }
  if (response.status === 429 || [4, 17, 32, 613, 80002].includes(err?.code ?? 0)) {
    const seconds = Number(response.headers.get("retry-after"));
    throw new MetaError(
      "Limite da Meta atingido.",
      "retry",
      "limit",
      Number.isFinite(seconds) && seconds > 0 ? seconds : 60,
    );
  }
  if (err?.code === 190 || response.status === 401)
    throw new MetaError("Reconecte a conta do Instagram.", "permanent", "expired");
  if (sending && [2534025, 2534023, 2534024, 2534014, 2534066].includes(err?.error_subcode ?? 0))
    throw new MetaError("A Meta recusou a resposta privada.", "permanent", "private_reply_ineligible");
  if (err?.error_subcode === 2534022)
    throw new MetaError("A Meta recusou a janela de resposta.", "permanent", "window_closed");
  if (err?.code === 230) throw new MetaError("Consentimento pendente", "permanent", "consent");
  if (err?.code === 10 || err?.code === 200 || response.status === 403)
    throw new MetaError("Revise as permissões da conta.", "permanent", "permissions");
  if (err?.is_transient || response.status >= 500 || response.status === 408 || data === null)
    throw new MetaError(
      "Não foi possível confirmar a resposta da Meta.",
      sending ? "uncertain" : "retry",
    );
  if (response.status === 400 && err?.code === 100 && !sending) {
    const category = url.pathname.endsWith("/comments") ? "comments" :
      url.pathname.endsWith("/conversations") ? "conversations" : "node";
    const msg = String((data as {error?: {message?: string}})?.error?.message ?? "");
    const hint = /permission|access to|cannot be loaded/i.test(msg) ? "access" :
      /limit|too many/i.test(msg) ? "limit" : /field/i.test(msg) ? "field" :
      /token/i.test(msg) ? "token" : "parameter";
    console.warn("MiniChat Graph GET",category,err.error_subcode ?? 0,hint);
  }
  if (response.status === 400 && err?.code === 100)
    throw new MetaError("Parâmetro recusado pela Meta.", "permanent", "invalid_parameter");
  if (!response.ok || err) throw new MetaError("A Meta recusou a operação.");
  return data;
}
export function graph(
  path: string,
  token: string,
  method: "GET" | "POST" | "DELETE" = "GET",
  data?: unknown,
  sending = false,
  host: GraphHost = "graph.instagram.com",
) {
  const version = process.env.META_GRAPH_API_VERSION;
  if (!version || !/^v\d{1,2}\.\d$/.test(version)) configError();
  return graphRequest(
    new URL("https://" + host + "/" + version + "/" + path),
    {
      method,
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: data === undefined ? undefined : JSON.stringify(data),
    },
    sending,
  );
}
const longToken = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().positive(),
});
export async function oauthTokens(code: string, info: Config) {
  const body = new FormData();
  for (const [k, v] of Object.entries({ ...info, grant_type: "authorization_code", code }))
    body.set(k, v);
  const raw = await graphRequest(new URL("https://api.instagram.com/oauth/access_token"), {
    method: "POST",
    body,
  });
  const grant = z.object({
    access_token: z.string().min(1),
    permissions: z.union([z.string(), z.array(z.string())]).optional(),
  });
  const { access_token, permissions: granted } = grant
    .or(z.object({ data: z.tuple([grant]) }).transform((r) => r.data[0]))
    .parse(raw);
  const scopes = Array.isArray(granted) ? granted : (granted?.split(/[,\s]+/) ?? []);
  if (!permissions.every((p) => scopes.includes(p)))
    throw new MetaError("Autorize todas as permissões solicitadas.", "permanent", "permissions");
  const url = new URL("https://graph.instagram.com/access_token");
  url.search = new URLSearchParams({
    grant_type: "ig_exchange_token",
    client_secret: info.client_secret,
    access_token,
  }).toString();
  return { ...longToken.parse(await graphRequest(url)), scopes: permissions };
}
export async function renew(token: string) {
  const url = new URL("https://graph.instagram.com/refresh_access_token");
  url.search = new URLSearchParams({
    grant_type: "ig_refresh_token",
    access_token: token,
  }).toString();
  return longToken.parse(await graphRequest(url));
}

export type SendAction = {
  type: "private" | "public" | "message";
  recipient: string;
  text: string;
  prompt?: "want" | "check";
  quickReplies?: string[];
  buttons?: { title: string; url: string }[];
};
export async function sendAction(
  token: string,
  account: string,
  action: SendAction,
  check?: () => Promise<boolean>,
  host: GraphHost = "graph.instagram.com",
): Promise<string> {
  const recipient = id.parse(action.recipient);
  const target = id.parse(account);
  const body = z.string().min(1).max(1000).parse(action.text);
  if (action.type === "private") {
    const raw = await graph(recipient + "?fields=timestamp", token, "GET", undefined, false, host);
    const created = Date.parse(z.object({ timestamp: z.string() }).parse(raw).timestamp);
    if (!Number.isFinite(created) || created > Date.now() || Date.now() - created >= 7 * 86400000)
      throw new MetaError("Fora do prazo de sete dias da resposta privada.");
  }
  const links = action.buttons?.map(({ title, url }) => {
    const href = safeManychatLink(url);
    if (!href || !title.trim() || title.length > 20) throw new MetaError("Botão inválido.");
    return { type: "web_url", title: title.trim(), url: href };
  });
  const buttons = action.prompt
    ? [
        ...(links ?? []),
        {
          type: "postback",
          title: action.prompt === "want" ? "Quero receber" : "Já segui",
          payload: action.prompt === "want" ? "GMR_WANT" : "GMR_CHECK",
        },
      ]
    : links;
  if (
    buttons &&
    (action.type === "public" ||
      buttons.length < 1 ||
      buttons.length > 3 ||
      body.length > 640 ||
      action.quickReplies?.length)
  )
    throw new MetaError("Revise os botões do Direct.");
  const quick =
    action.type !== "public"
      ? z.array(z.string().min(1).max(20)).max(13).optional().parse(action.quickReplies)
      : undefined;
  if (check && !(await check()))
    throw new MetaError("O envio foi bloqueado antes de chegar à Meta.");
  const dispatch = async () =>
    action.type === "public"
      ? await graph(recipient + "/replies", token, "POST", { message: body }, true, host)
      : await graph(
          target + "/messages",
          token,
          "POST",
          {
            recipient: action.type === "private" ? { comment_id: recipient } : { id: recipient },
            message: buttons
              ? {
                  attachment: {
                    type: "template",
                    payload: { template_type: "button", text: body, buttons },
                  },
                }
              : {
                  text: body,
                  quick_replies: quick?.length
                    ? quick.map((title) => ({ content_type: "text", title, payload: title }))
                    : undefined,
                },
          },
          true,
          host,
        );
  const result = await dispatch().catch(async (error) => {
    if (
      action.type !== "private" ||
      !buttons?.length ||
      !(error instanceof MetaError) ||
      error.reason !== "invalid_parameter"
    )
      throw error;
    if (action.prompt) throw error;
    const text = [body, ...(links ?? []).map((b) => b.title + " " + b.url)].join("\n");
    if (text.length > 1000) throw error;
    return {
      message_id: await sendAction(
        token,
        account,
        { ...action, buttons: undefined, prompt: undefined, text },
        check,
        host,
      ),
    };
  });
  const key = action.type === "public" ? "id" : "message_id";
  const sent = z.object({ [key]: z.string().min(1) }).safeParse(result).data?.[key];
  if (!sent) throw new MetaError("Envio sem identificador. Revise antes de repetir.", "uncertain");
  return sent;
}
export async function profileAndSubscribe(token: string, expected: string) {
  const profile = z
    .object({ user_id: id, account_type: z.enum(["BUSINESS", "MEDIA_CREATOR", "CREATOR"]) })
    .parse(await graph("me?fields=user_id,account_type", token));
  if (profile.user_id !== expected) throw new MetaError("Selecione a mesma conta profissional.");
  await subscribe(token, profile.user_id, "graph.instagram.com");
}

export async function subscribe(token: string, account: string, host: GraphHost) {
  const response = await graph(
    id.parse(account) + "/subscribed_apps?subscribed_fields=" + fields.join(","),
    token,
    "POST",
    undefined,
    false,
    host,
  );
  z.object({ success: z.literal(true) }).parse(response);
}
export async function processWebhook(
  request: Request,
  secret: string,
  save: (events: Received[], publisher: boolean) => Promise<void>,
  publisherSecret = "",
) {
  const status = (code: number) => new Response(null, { status: code });
  if (!secret && !publisherSecret) return status(503);
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  )
    return status(415);
  const reader = request.body?.getReader();
  if (!reader) return status(400);
  let publisher = false;
  let events: Received[];
  try {
    const chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 1048576) {
        void reader.cancel().catch(() => {});
        return status(413);
      }
      chunks.push(value);
    }
    const raw = Buffer.concat(chunks);
    const signature = request.headers.get("x-hub-signature-256");
    publisher = signMatches(raw, signature, publisherSecret);
    if (!publisher && !signMatches(raw, signature, secret)) return status(403);
    events = normalizedEvents(JSON.parse(raw.toString("utf8")));
  } catch {
    return status(400);
  }
  try {
    if (events.length) await save(events, publisher);
    return status(200);
  } catch {
    return status(503);
  }
}

export async function sendFollow(
  token: string,
  account: string,
  action: SendAction,
  check: () => Promise<boolean>,
  host: GraphHost,
) {
  if (action.type === "private") {
    const opening: SendAction = {
      type: "private", recipient: action.recipient, text: action.text, prompt: "want",
    };
    try {
      return await sendAction(token, account, opening, check, host);
    } catch (error) {
      // Retry only an explicit template rejection, keeping a tappable action.
      if (!(error instanceof MetaError) || error.reason !== "invalid_parameter") throw error;
      return sendAction(
        token,
        account,
        { ...opening, prompt: undefined, quickReplies: ["Quero receber"] },
        check,
        host,
      );
    }
  }
  if (action.type !== "message" || !action.buttons?.length)
    throw new MetaError("Pedido incompleto");
  const user = id.parse(action.recipient);
  let follows: unknown;
  try {
    follows = (
      (await graph(
        user + "?fields=is_user_follow_business",
        token,
        "GET",
        undefined,
        false,
        host,
      )) as { is_user_follow_business?: unknown }
    ).is_user_follow_business;
  } catch (e) {
    if (!(e instanceof MetaError) || e.reason !== "consent") throw e;
  }
  if (follows === true) return sendAction(token, account, action, check, host);
  if (follows !== false) {
    return {
      pending: await sendAction(
        token,
        account,
        {
          type: "message",
          recipient: user,
          text: "Ainda não consegui confirmar se você segue o perfil. Toque em Já segui para eu conferir de novo.",
          quickReplies: ["Já segui"],
        },
        check,
        host,
      ),
    };
  }
  const { username } = z
    .object({ username: z.string().regex(/^[A-Za-z0-9_.]{1,30}$/) })
    .parse(
      await graph(id.parse(account) + "?fields=username", token, "GET", undefined, false, host),
    );
  return {
    pending: await sendAction(
      token,
      account,
      {
        type: "message",
        recipient: user,
        text: "Siga @" + username + " para liberar o material. Depois, volte aqui e toque em Já segui.",
        buttons: [{ title: "Abrir perfil", url: "https://www.instagram.com/" + username + "/" }],
        prompt: "check",
      },
      check,
      host,
    ),
  };
}

export const publisherId = "2201393490722211";
export const publisherConfig = "1844247529947432";
export const publisherAccount = (name: string) =>
  ["guimr__", "iaguimr__", "iaguimr_"].includes(name.trim().replace(/^@/, "").toLowerCase());
export const publisherSecret = () =>
  process.env.MANYCHAT_PUBLISHER_APP_SECRET?.trim() ||
  (process.env.META_APP_ID?.trim() === publisherId ? process.env.META_APP_SECRET?.trim() : "") ||
  "";
export const publisherPrefix = "publisher-v1:";
export const matchesProvider = (cipher: string, publisher: boolean) =>
  !!cipher && cipher.startsWith(publisherPrefix) === publisher;
export function stateSignature(
  secret: string,
  nonce: string,
  bind: string,
  workspace: string,
  account: string,
  igId: string,
  client: string,
  configId?: string,
) {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["direct-v1", nonce, bind, workspace, account, igId, client, configId]))
    .digest("hex");
}
