import { createClient } from "npm:@supabase/supabase-js@2.117.3";
import webPush from "npm:web-push@3.6.7";
import { parsePushRequest, pushBatchLimit, validPushEndpoint } from "./push-contract.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info, x-region, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const env = (name: string) => Deno.env.get(name)?.trim();
const fixedContact = "https://mausehot.vercel.app";
const json = (data: object, status = 200) => Response.json(data, { status, headers });
type Device = { id: string; endpoint: string; public_key: string; auth_key: string };
type Vapid = { publicKey: string; privateKey: string; subject: string };

function configuredVapid(): Vapid | null {
  const publicKey = env("SALES_PUSH_PUBLIC_KEY");
  const privateKey = env("SALES_PUSH_PRIVATE_KEY");
  const subject = env("SALES_PUSH_SUBJECT") ?? fixedContact;
  return publicKey && privateKey ? { publicKey, privateKey, subject } : null;
}

async function deliver(device: Device, payload: string, vapidDetails: Vapid) {
  if (!validPushEndpoint(device.endpoint)) return false;
  try {
    const request = webPush.generateRequestDetails(
      { endpoint: device.endpoint, keys: { p256dh: device.public_key, auth: device.auth_key } },
      payload,
      { vapidDetails, TTL: 3600, urgency: "normal" },
    );
    const response = await fetch(request.endpoint, {
      method: "POST",
      headers: request.headers,
      body: request.body ? new Uint8Array(request.body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(4500),
    });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return json({ error: "Método indisponível." }, 405);
  const token = req.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return json({ error: "Entre para continuar." }, 401);

  try {
    const url = env("SUPABASE_URL");
    const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ error: "Serviço indisponível." }, 503);
    const client = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: auth, error: authError } = await client.auth.getUser(token);
    if (authError || !auth.user) return json({ error: "Entre para continuar." }, 401);

    const raw = await req.text();
    const input = raw.length <= 4096 ? parsePushRequest(JSON.parse(raw)) : null;
    if (!input) return json({ error: "Dados da notificação inválidos." }, 400);

    const { data, error } = await client.rpc("platform_push_audience", {
      p_actor: auth.user.id,
      p_kind: input.action === "setup" ? "update" : input.kind,
      p_audience: input.action === "setup" ? "self" : input.audience,
    });
    if (error?.code === "42501") return json({ error: "Acesso exclusivo da administração." }, 403);
    if (error) return json({ error: "Não foi possível consultar o público." }, 503);

    const { data: stored, error: storageError } = await client.rpc("platform_push_credentials");
    if (storageError) return json({ error: "Não foi possível consultar a configuração." }, 503);
    const vapid = (stored as Vapid | null) ?? configuredVapid();
    if (input.action === "setup") {
      if (vapid) return json({ ready: true });
      const { data: initialized, error: setupError } = await client.rpc(
        "platform_push_initialize",
        {
          p_actor: auth.user.id,
          p_credentials: { ...webPush.generateVAPIDKeys(), subject: fixedContact },
        },
      );
      if (setupError) return json({ error: "Não foi possível ativar o envio." }, 503);
      if (!initialized)
        return json(
          {
            error:
              "Já existem dispositivos inscritos. Configure as chaves VAPID existentes no Supabase antes de ativar o envio.",
          },
          409,
        );
      return json({ ready: true });
    }

    const devices = (data ?? []) as Device[];
    if (input.action === "preview")
      return json({ count: devices.length, limit: pushBatchLimit, ready: Boolean(vapid) });
    if (!vapid) return json({ error: "Ative o serviço de envio primeiro." }, 503);
    if (devices.length > pushBatchLimit || devices.length !== input.count)
      return json(
        { error: "O público mudou ou excede o limite. Confira a estimativa novamente." },
        409,
      );

    const payload = JSON.stringify({
      title: input.title,
      body: input.body,
      kind: input.kind,
      tag: "mousefy-" + crypto.randomUUID(),
    });
    let sent = 0;
    for (let offset = 0; offset < devices.length; offset += 16) {
      const results = await Promise.all(
        devices.slice(offset, offset + 16).map((device) => deliver(device, payload, vapid)),
      );
      sent += results.filter(Boolean).length;
    }
    return json({ sent, failed: devices.length - sent });
  } catch (error) {
    if (error instanceof SyntaxError)
      return json({ error: "Dados da notificação inválidos." }, 400);
    return json({ error: "Serviço de notificações indisponível." }, 503);
  }
});
