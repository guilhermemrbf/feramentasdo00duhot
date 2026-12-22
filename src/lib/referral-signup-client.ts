import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { takeSignupReferral } from "./referral-signup";

export async function claimSignupReferral(kind: "google" | "email", session: Session) {
  const code = takeSignupReferral(kind, session.user);
  if (!code) return;
  // A retry after an interrupted response is safe because the invitee is unique.
  for (const delay of [0, 800, 2400]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    try {
      const { error, status } = await supabase
        .rpc("mousefy_claim_referral", { p_code: code })
        .setHeader("Authorization", `Bearer ${session.access_token}`);
      if (!error || (status > 0 && status < 500 && status !== 429)) return;
    } catch {
      // A referral request must never interrupt the auth flow.
    }
  }
}
