import { createClient } from "@supabase/supabase-js";
import { buildDirectFlow } from "./manychat-flow.ts";
import { WHATSAPP_NETWORK_LINK } from "./support.ts";

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const headers = { "Cache-Control": "private, no-store", Vary: "Authorization" };
const fail = (status: number) =>
  Response.json({ error: "Prévia indisponível." }, { status, headers });

// Snapshot GMR/operacao/ofertas.json, 02. Never infer a guide URL from its sequence.
export function proposal(filename: string) {
  const buttons = [
    { title: "GUIA COMPLETO", url: null, status: "pending" },
    { title: "COPIE MINHA SKILL", url: "https://gmr-guias.pages.dev/skill" },
    { title: "PROMPTS GRÁTIS", url: WHATSAPP_NETWORK_LINK },
  ];
  const { nodes } = buildDirectFlow({
    publication: filename,
    keyword: "NUVEM",
    mode: "follow",
    buttonTitles: buttons.map((b) => b.title),
    followup: true,
    invite: true,
  });
  return {
    mode: "preview",
    canSchedule: false,
    needs: ["Link público aprovado para o guia NUVEM"],
    account: "@guimr__",
    filename,
    offer: "Seu primeiro notebook na nuvem com o Kaggle",
    caption:
      "O vídeo mostra como abrir um notebook no Kaggle e conferir as opções de processamento na nuvem. Veja quais recursos estão disponíveis na sua sessão antes de começar.\n\nComente NUVEM para receber o guia da GMR por DM.",
    rule: {
      keyword: "NUVEM",
      guide: null,
      verifyFollower: true,
      openingButton: "Quero receber",
      buttons,
    },
    followup: {
      mode: "proposal",
      stop: "SAIR",
      windowHours: 24,
      steps: [
        {
          after: "delivery_accepted",
          delayMinutes: 30,
          text: nodes.find((n) => n.id === "question")!.detail,
          quickReplies: ["Consegui", "Preciso de ajuda"],
        },
        {
          after: "question_accepted",
          delayMinutes: 120,
          text: nodes.find((n) => n.id === "invite")!.detail,
          button: { title: "Entrar no grupo", url: WHATSAPP_NETWORK_LINK },
        },
      ],
    },
  };
}

export async function previewReel(request: Request, env = process.env, http: typeof fetch = fetch) {
  if (request.method !== "GET") return fail(405);
  const auth = request.headers.get("authorization");
  if (!auth || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(auth)) return fail(401);
  const params = new URL(request.url).searchParams;
  const names = ["workspaceId", "accountId", "assetId"];
  if (params.size !== 3 || names.some((k) => !uuid.test(params.get(k) ?? ""))) return fail(400);
  const [workspace, account, asset] = names.map((k) => params.get(k)!);
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return fail(503);
  try {
    const db = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        headers: { Authorization: auth },
        fetch: (url, options) =>
          http(url, { ...options, redirect: "error", signal: AbortSignal.timeout(6000) }),
      },
    });
    const session = await db.auth.getUser(auth.slice(7));
    if (
      session.error ||
      session.data.user?.role !== "authenticated" ||
      session.data.user.is_anonymous
    )
      return fail(401);
    const approved = await db.rpc("platform_is_approved", {}, { get: true });
    if (approved.error || approved.data !== true) return fail(403);
    const role = await db.rpc(
      "has_workspace_role",
      { target_workspace: workspace, allowed_roles: ["owner", "admin", "editor"] },
      { get: true },
    );
    if (role.error || role.data !== true) return fail(403);
    const profile = await db
      .from("instagram_accounts")
      .select("id")
      .eq("workspace_id", workspace)
      .eq("id", account)
      .eq("username", "guimr__")
      .eq("connection_status", "connected")
      .maybeSingle();
    if (profile.error || profile.data?.id !== account) return fail(404);
    const media = await db
      .from("media_assets")
      .select("id,original_filename")
      .eq("workspace_id", workspace)
      .eq("id", asset)
      .eq("reel_account_id", account)
      .is("archived_at", null)
      .eq("mime_type", "video/mp4")
      .in("status", ["ready", "uploaded"])
      .like("storage_path", "drive/%")
      .not("storage_path", "like", "drive/story/%")
      .maybeSingle();
    if (
      media.error ||
      media.data?.id !== asset ||
      !/^Reel 0?2\.mp4$/i.test(media.data.original_filename)
    )
      return fail(404);
    return Response.json(proposal(media.data.original_filename), { headers });
  } catch {
    return fail(503);
  }
}
