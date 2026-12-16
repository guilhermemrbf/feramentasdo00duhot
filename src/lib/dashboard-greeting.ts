import { readMouseHotSettings } from "./mousehot-settings.ts";

const brasiliaHour = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  hour: "numeric",
  hourCycle: "h23",
});

type DashboardUser = {
  email?: string;
  user_metadata: Record<string, unknown>;
};

export function accountFirstName(user: DashboardUser | null, isAdmin: boolean) {
  const admin = isAdmin && user?.email?.toLowerCase() === "scaleupperformance@gmail.com";
  const metadata = user?.user_metadata;
  const name = [
    readMouseHotSettings(metadata).displayName,
    admin ? "Guilherme" : undefined,
    metadata?.given_name,
    metadata?.full_name,
    metadata?.name,
  ].find(
    (value): value is string => typeof value === "string" && !!value.trim() && !value.includes("@"),
  );
  return name?.trim().split(/\s+/)[0];
}

export function dashboardGreeting(now: Date, user: DashboardUser | null, isAdmin: boolean) {
  const hour = Number(brasiliaHour.format(now));
  const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  const firstName = accountFirstName(user, isAdmin);
  return firstName ? `${greeting}, ${firstName}!` : `${greeting}!`;
}
