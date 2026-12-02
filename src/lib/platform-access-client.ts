import { supabase } from "@/integrations/supabase/client";
import type { PlatformAccess } from "@/lib/platform-access";

type RpcResult<T> = PromiseLike<{ data: T | null; error: { message: string } | null }>;

type PlatformRpc = {
  rpc(name: "platform_access_status"): RpcResult<PlatformAccess>;
  rpc(
    name: "platform_admin_create_invite",
    params: { p_email: string; p_duration: "short" | "month" },
  ): RpcResult<string>;
  rpc(name: "platform_start_trial", params: { p_token: string }): RpcResult<PlatformAccess>;
};

export const platformRpc = supabase as unknown as PlatformRpc;

export async function rpcData<T>(query: RpcResult<T>): Promise<T | null> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}
