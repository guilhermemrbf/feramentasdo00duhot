import { indexablePage } from "./public-seo.ts";

export type AccessStatus =
  | "admin"
  | "approved"
  | "free"
  | "trial"
  | "pending"
  | "denied"
  | "expired"
  | "unverified";

export type PlatformAccess = {
  status: AccessStatus;
  trial_expires_at: string | null;
  server_now: string;
};

const publicRoutes = new Set([
  "/",
  "/assinatura",
  "/convite",
  "/privacidade",
  "/exclusao-de-dados",
]);
export const trialRoutes = new Set([
  "/limpar-metadados",
  "/gerar-preview",
  "/otimizar-criativos",
  "/automacao-instagram",
]);

export function isPublicRoute(path: string) {
  return publicRoutes.has(path) || indexablePage(path);
}

export function accessForRoute(path: string, status: AccessStatus) {
  if (isPublicRoute(path)) return true;
  if (path === "/aprovacoes") return status === "admin";
  // The product remains explorable after sign-up. Mutating operations are
  // independently enforced by the server and database access policies.
  return true;
}

export function canExecuteTools(status: AccessStatus | null, toolPath?: string) {
  return (
    status === "admin" ||
    status === "approved" ||
    (status === "trial" && !!toolPath && trialRoutes.has(toolPath))
  );
}

export function secondsRemaining(expiresAt: string | null, now: number) {
  if (!expiresAt) return 0;
  const remaining = Date.parse(expiresAt) - now;
  return Number.isFinite(remaining) ? Math.max(0, Math.ceil(remaining / 1000)) : 0;
}

export function inviteFromHash(hash: string) {
  return /^#[a-f0-9]{64}$/.test(hash) ? hash.slice(1) : null;
}
