import { supabase } from "@/integrations/supabase/client";

export type LoginProvider = "google" | "apple";
export const loginProviders: LoginProvider[] =
  import.meta.env.VITE_APPLE_LOGIN_ENABLED === "true" ? ["google", "apple"] : ["google"];
export const providerNames = { google: "Google", apple: "Apple" };

export async function signInWithProvider(provider: LoginProvider, redirectTo: string) {
  if (!loginProviders.includes(provider)) throw new Error("Forma de acesso indisponível.");
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo },
  });
  if (error) throw error;
}
