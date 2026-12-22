import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type LoginProvider = "google" | "apple";
export const providerNames = { google: "Google", apple: "Apple" };

let settingsRequest: Promise<boolean> | undefined;

export function isAppleLoginAvailable(): Promise<boolean> {
  if (import.meta.env.VITE_APPLE_LOGIN_ENABLED === "false") return Promise.resolve(false);
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return Promise.resolve(false);

  // All login surfaces share one request. A failed request can be retried on the next mount.
  settingsRequest ??= (async () => {
    try {
      const response = await fetch(`${url.replace(/\/+$/, "")}/auth/v1/settings`, {
        headers: { apikey: key },
        cache: "no-store",
        signal: AbortSignal.timeout(4_000),
      });
      if (!response.ok) throw new Error("Auth settings unavailable");
      const settings = await response.json();
      return settings?.external?.apple === true;
    } catch {
      return false;
    }
  })().finally(() => {
    settingsRequest = undefined;
  });
  return settingsRequest;
}

export function useLoginProviders(): LoginProvider[] {
  const [appleAvailable, setAppleAvailable] = useState(false);

  useEffect(() => {
    let active = true;
    function refreshAvailability() {
      void isAppleLoginAvailable().then((available) => {
        if (active) setAppleAvailable(available);
      });
    }
    refreshAvailability();
    window.addEventListener("focus", refreshAvailability);
    window.addEventListener("pageshow", refreshAvailability);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshAvailability);
      window.removeEventListener("pageshow", refreshAvailability);
    };
  }, []);

  return appleAvailable ? ["google", "apple"] : ["google"];
}

export async function signInWithProvider(provider: LoginProvider, redirectTo: string) {
  if (provider === "apple" && !(await isAppleLoginAvailable())) {
    throw Object.assign(new Error("O acesso com Apple está indisponível no momento."), {
      code: "provider_disabled",
    });
  }
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo },
  });
  if (error) throw error;
}
