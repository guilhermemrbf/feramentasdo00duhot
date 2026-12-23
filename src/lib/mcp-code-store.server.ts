import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { SupabaseClient } from "@supabase/supabase-js";
const db = supabaseAdmin as unknown as SupabaseClient;
import type { Store } from "./mcp-issuer.server";
import { z } from "zod";
import { validMcpDashboardOrigin } from "./mcp-dashboard-origin";
export const codeStore: Store = async (hash, grant, client, user, space) => {
  const { data, error } = await db.rpc("mcp_code_once", {
    p_hash: hash,
    p_grant: grant,
    p_client: client,
    p_user: user ?? null,
    p_space: space ?? null,
  });
  if (error) throw Error("Código indisponível.");
  return data;
};
export async function access(
  action: string,
  user: string,
  client: string,
  space?: string,
  id?: string,
) {
  const { data, error } = await db.rpc("mcp_access", {
    p_action: action,
    p_user: user,
    p_client: client,
    p_space: space ?? null,
    p_id: id ?? null,
  });
  if (error) throw Error("Acesso indisponível.");
  return data;
}
export async function consentRequest(request: Request) {
  const denied = () =>
    new Response(null, { status: 403, headers: { "cache-control": "no-store" } });
  const origin = process.env.MOUSEFY_MCP_ORIGIN;
  if (
    !origin ||
    !validMcpDashboardOrigin(request, origin) ||
    request.headers.get("content-type") !== "application/json"
  )
    return denied();
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/)?.[1];
  if (!token) return denied();
  const session = await db.auth.getUser(token);
  const user = session.data.user;
  if (session.error || !user || user.is_anonymous || user.role !== "authenticated") return denied();
  const body = await request.json();
  const client = process.env.MOUSEFY_MCP_CLIENT_ID;
  if (!client) return denied();
  const json = (data: unknown) => Response.json(data, { headers: { "cache-control": "no-store" } });
  if (body?.action === "grants") return json(await access("grants", user.id, client));
  if (body?.action === "revoke" && z.string().uuid().safeParse(body.grantId).success)
    return json(await access("revoke", user.id, client, undefined, body.grantId));
  if (request.headers.get("origin") !== origin) return denied();
  if (
    typeof body?.query !== "string" ||
    body.query.length > 6000 ||
    typeof body.action !== "string"
  )
    return denied();
  const { decision } = await import("./mcp-issuer.server");
  if (body.action === "approve" && !z.string().uuid().safeParse(body.workspaceId).success)
    return denied();
  const result = await decision(
    new URLSearchParams(body.query),
    body.action,
    user.id,
    codeStore,
    process.env,
    body.workspaceId,
  );
  if (result.ok && body.action === "review")
    return json({ ...(await result.json()), workspaces: await access("spaces", user.id, client) });
  return result;
}
