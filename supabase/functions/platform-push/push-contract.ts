export const pushKinds = ["promotion", "reminder", "update"] as const;
export const pushAudiences = ["self", "free", "paid", "all"] as const;
export const pushBatchLimit = 250;
export type PushKind = (typeof pushKinds)[number];
export type PushAudience = (typeof pushAudiences)[number];

type Selection = { kind: PushKind; audience: PushAudience };
export type PushRequest =
  | { action: "setup" }
  | (Selection & { action: "preview" })
  | (Selection & { action: "send"; title: string; body: string; count: number });

export function parsePushRequest(value: unknown): PushRequest | null {
  if (!value || typeof value !== "object") return null;
  const request = value as Record<string, unknown>;
  if (request.action === "setup") return { action: "setup" };
  const { kind, audience } = request as Selection;
  if (!pushKinds.includes(kind) || !pushAudiences.includes(audience)) return null;
  if (request.action === "preview") return { action: "preview", kind, audience };
  const title = typeof request.title === "string" ? request.title.trim() : "";
  const body = typeof request.body === "string" ? request.body.trim() : "";
  const count = request.count;
  if (
    request.action !== "send" ||
    !title ||
    title.length > 65 ||
    !body ||
    body.length > 240 ||
    typeof count !== "number" ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > pushBatchLimit
  )
    return null;
  return { action: "send", kind, audience, title, body, count };
}

export function validPushEndpoint(endpoint: string) {
  if (endpoint.length > 2048) return false;
  try {
    const url = new URL(endpoint);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.hash &&
      url.pathname.length > 1 &&
      (["fcm.googleapis.com", "updates.push.services.mozilla.com"].includes(url.hostname) ||
        url.hostname.endsWith(".push.apple.com") ||
        url.hostname.endsWith(".notify.windows.com"))
    );
  } catch {
    return false;
  }
}
