import type { User } from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { claimSignupReferral } from "@/lib/referral-signup-client";
import { captureReferral, clearReferralVisit, prepareGoogleReferral } from "@/lib/referral-signup";
import { platformRpc, rpcData } from "@/lib/platform-access-client";
import {
  accessLinkIssue,
  clearFailedAccessCallback,
  readAccessCallback,
  type AccessLinkIssue,
} from "./access-callback";
import {
  canExecuteTools,
  secondsRemaining,
  type AccessStatus,
  type PlatformAccess,
} from "@/lib/platform-access";

type AccessContext = {
  user: User | null;
  passwordRecovery: boolean;
  checkingAccessLink: boolean;
  accessLinkError: AccessLinkIssue | null;
  status: AccessStatus | null;
  isSessionLoading: boolean;
  isLoading: boolean;
  isError: boolean;
  expiresAt: string | null;
  trialSource: PlatformAccess["trial_source"];
  offsetMs: number;
  refresh: () => Promise<void>;
};

const Context = createContext<AccessContext | undefined>(undefined);

export function usePlatformAccess() {
  const access = useContext(Context);
  if (!access) throw new Error("PlatformAccessProvider is missing");
  return access;
}

export function usePlanAccess() {
  const { status, isError, expiresAt, offsetMs } = usePlatformAccess();
  const navigate = useNavigate();
  const canExecute =
    !isError &&
    canExecuteTools(status) &&
    (status !== "trial" || secondsRemaining(expiresAt, Date.now() + offsetMs) > 0);
  const requirePlan = useCallback(
    (event?: { preventDefault(): void }) => {
      if (
        canExecute &&
        (status !== "trial" || secondsRemaining(expiresAt, Date.now() + offsetMs) > 0)
      )
        return true;
      event?.preventDefault();
      void navigate({ to: "/assinatura" });
      return false;
    },
    [canExecute, expiresAt, navigate, offsetMs, status],
  );
  return { canExecute, requirePlan };
}

export function PlatformAccessProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [recoveryUserId, setRecoveryUserId] = useState<string | null>(null);
  const [checkingAccessLink, setCheckingAccessLink] = useState(false);
  const [accessLinkError, setAccessLinkError] = useState<AccessLinkIssue | null>(null);
  const [authFailed, setAuthFailed] = useState(false);
  const [expiredAt, setExpiredAt] = useState<string>();
  const userId = user?.id;
  const query = useQuery({
    queryKey: ["platform-access", userId],
    enabled: !!userId,
    queryFn: async () => {
      const startedAt = Date.now();
      const data = await rpcData(platformRpc.rpc("platform_access_status"));
      if (!data?.status) throw new Error("Não foi possível confirmar seu acesso.");
      const offsetMs = Date.parse(data.server_now) - (startedAt + Date.now()) / 2;
      return { ...data, offsetMs };
    },
    retry: false,
    refetchInterval: (entry) => {
      const state = entry.state.data?.status;
      return state && state !== "approved" && state !== "admin" ? 12_000 : 30_000;
    },
  });

  useEffect(() => {
    const callbackUrl = new URL(window.location.href);
    const callback = readAccessCallback(callbackUrl);
    captureReferral(callbackUrl);
    let googleCallbackVerified = false;
    let checking = !!callback;
    let active = true;
    let previousUserId: string | undefined;
    setCheckingAccessLink(checking);

    function finishAccessLink(error: AccessLinkIssue | null) {
      if (!active) return;
      checking = false;
      googleCallbackVerified = !error && !!callback?.code && !callback.recovery;
      if (error && callback?.code) prepareGoogleReferral(null);
      if (error && window.location.href === callbackUrl.href) {
        const cleanUrl = clearFailedAccessCallback(callbackUrl);
        window.history.replaceState(window.history.state, "", cleanUrl);
      }
      setAccessLinkError(error);
      setCheckingAccessLink(false);
    }

    try {
      const auth = supabase.auth;
      const { data } = auth.onAuthStateChange((event, session) => {
        if (event === "PASSWORD_RECOVERY" && session) {
          setRecoveryUserId(session.user.id);
          setAccessLinkError(null);
        }
        if (event === "SIGNED_IN" && session && session.user.id !== previousUserId && !checking)
          setAccessLinkError(null);
        if (event === "SIGNED_OUT") setRecoveryUserId(null);
        if (session && (event === "INITIAL_SESSION" || event === "SIGNED_IN")) {
          clearReferralVisit();
          if (!callback?.recovery) {
            window.setTimeout(() => {
              if (!active || previousUserId !== session.user.id) return;
              if (googleCallbackVerified) void claimSignupReferral("google", session);
              void claimSignupReferral("email", session);
            }, 0);
          }
        }
        previousUserId = session?.user.id;
        setUser(session?.user ?? null);
      });
      if (callback) {
        // The SDK owns the exchange. It may leave the code in place if this browser lacks its verifier.
        void auth.initialize().then(
          ({ error }) =>
            finishAccessLink(accessLinkIssue(callback, new URL(window.location.href), error)),
          () => finishAccessLink("failed"),
        );
      }
      return () => {
        active = false;
        data.subscription.unsubscribe();
      };
    } catch {
      if (callback) finishAccessLink("failed");
      setAuthFailed(true);
      setUser(null);
    }
  }, []);

  const data: (PlatformAccess & { offsetMs: number }) | undefined = query.data;
  const expiresAt = data?.trial_expires_at ?? null;
  const offsetMs = data?.offsetMs ?? 0;

  useEffect(() => {
    if (data?.status !== "trial" || !expiresAt) return;
    let expiryTimer: number;
    const checkExpiry = () => {
      const remaining = Date.parse(expiresAt) - Date.now() - offsetMs;
      if (remaining > 0) {
        expiryTimer = window.setTimeout(checkExpiry, Math.min(remaining, 2_147_483_647));
        return;
      }
      setExpiredAt(expiresAt);
      void queryClient.invalidateQueries({ queryKey: ["platform-access", userId] });
    };
    checkExpiry();
    return () => window.clearTimeout(expiryTimer);
  }, [data?.status, expiresAt, offsetMs, queryClient, userId]);

  const status = !user
    ? null
    : !query.isError && data?.status && !(data.status === "trial" && expiredAt === expiresAt)
      ? data.status
      : "free";
  return (
    <Context.Provider
      value={{
        user: user ?? null,
        passwordRecovery: !!userId && userId === recoveryUserId,
        checkingAccessLink,
        accessLinkError,
        status,
        expiresAt,
        trialSource: data?.trial_source ?? null,
        offsetMs,
        isSessionLoading: user === undefined,
        isLoading: user === undefined || (!!user && query.isPending),
        isError: authFailed || query.isError,
        refresh: async () => {
          await queryClient.invalidateQueries({ queryKey: ["platform-access", userId] });
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
