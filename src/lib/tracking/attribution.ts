export const trackingToken = /^[A-Za-z0-9_-]{43}$/;

export function trackingOrigin(input: string): string | null {
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || url.username || url.password || url.href !== url.origin + "/")
      return null;
    return url.origin;
  } catch {
    return null;
  }
}

const containsControlCharacters = (value: string) =>
  Array.from(value).some(
    (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
  );

const campaignParameters = ["utm_source", "utm_medium", "utm_campaign"] as const;

export function campaignIdentifier(params: URLSearchParams, kind: "campaign" | "adset" | "ad") {
  const key = kind + "_id";
  const values = params.getAll(key);
  const legacy = params.getAll("mh_" + key);
  if (values.length > 1 || legacy.length > 1) return undefined;
  if (values.length && legacy.length && values[0] !== legacy[0]) return undefined;
  const value = values[0] ?? legacy[0] ?? null;
  if (value !== null && !/^\d{1,32}$/.test(value)) return undefined;
  return value;
}

export function parseTrackingRequest(input: unknown, origin: string) {
  if (!input || typeof input !== "object") return null;
  if ("action" in input && input.action === "bind") {
    if (
      !("clickToken" in input) ||
      typeof input.clickToken !== "string" ||
      !trackingToken.test(input.clickToken) ||
      !("externalId" in input) ||
      typeof input.externalId !== "string" ||
      !input.externalId ||
      input.externalId.length > 160 ||
      input.externalId !== input.externalId.trim() ||
      containsControlCharacters(input.externalId)
    )
      return null;
    return { action: "bind" as const, clickToken: input.clickToken, externalId: input.externalId };
  }

  if (
    !("action" in input) ||
    input.action !== "click" ||
    !("advertisingConsent" in input) ||
    input.advertisingConsent !== true ||
    !("landingUrl" in input) ||
    typeof input.landingUrl !== "string" ||
    input.landingUrl.length > 4096
  )
    return null;

  try {
    const url = new URL(input.landingUrl);
    if (url.origin !== origin || url.username || url.password) return null;
    if (campaignParameters.some((key) => url.searchParams.getAll(key).length > 1)) return null;
    const [source, medium, campaign] = campaignParameters.map(
      (key) => url.searchParams.get(key)?.trim() || null,
    );
    const campaignId = campaignIdentifier(url.searchParams, "campaign");
    const adId = campaignIdentifier(url.searchParams, "ad");
    if (campaignId === undefined || adId === undefined) return null;
    if (!source && !campaignId && !adId) return null;
    if (
      [source, medium, campaign].some(
        (text) =>
          text && (text.length > 120 || text.includes("@") || containsControlCharacters(text)),
      )
    )
      return null;
    return { action: "click" as const, source, medium, campaign, campaignId, adId };
  } catch {
    return null;
  }
}
