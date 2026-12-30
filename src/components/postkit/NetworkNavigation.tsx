import { Instagram, Youtube } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useTikTokPilot } from "@/hooks/useTikTokPilot";
import { isSocialProviderAvailable } from "@/lib/social-availability";
export const networks = [
  { provider: "instagram", label: "Instagram", icon: Instagram },
  { provider: "tiktok", label: "TikTok", icon: TikTokIcon },
  { provider: "youtube", label: "YouTube Shorts", icon: Youtube },
] as const;

function TikTokIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M16.66 2c.34 2.48 1.73 3.96 4.14 4.12v3.02c-1.4.14-2.62-.32-4.04-1.16v5.66c0 7.2-7.85 9.45-11.01 4.29C3.72 14.62 4.96 8.8 11.49 8.57v3.19c-.5.08-.99.2-1.47.36-1.41.47-2.21 1.35-1.99 2.9.43 2.98 5.89 3.86 5.43-1.97V2z" />
    </svg>
  );
}

export function NetworkNavigation({
  active,
  workspaceId,
}: {
  active: (typeof networks)[number]["provider"];
  workspaceId: string;
}) {
  const pilot = useTikTokPilot(workspaceId);
  return (
    <nav
      aria-label="Redes do Automatic Post"
      className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-card p-1 sm:max-w-2xl"
    >
      {networks.map(({ provider, label, icon: Icon }) =>
        provider === "tiktok" && pilot === "allowed" && !isSocialProviderAvailable(provider) ? (
          <Link
            key={provider}
            to="/piloto-tiktok"
            aria-current={active === "tiktok" ? "page" : undefined}
            className="aria-[current=page]:bg-red-500/10 aria-[current=page]:text-foreground flex min-h-12 flex-col items-center justify-center gap-1 rounded-lg text-xs font-semibold hover:bg-muted sm:flex-row sm:gap-2 sm:text-sm"
          >
            <span className="flex items-center gap-1">
              <Icon aria-hidden="true" className="size-4" />
              TikTok
            </span>
            <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-[10px]">Piloto</span>
          </Link>
        ) : provider !== "instagram" && !isSocialProviderAvailable(provider) ? (
          <button
            key={provider}
            type="button"
            disabled
            aria-disabled="true"
            className="flex min-h-12 min-w-0 cursor-not-allowed flex-col items-center justify-center gap-1 rounded-lg px-1 text-center text-xs font-medium leading-tight text-muted-foreground sm:flex-row sm:gap-2 sm:text-sm"
          >
            <span className="flex items-center gap-1">
              <Icon aria-hidden="true" className="hidden size-4 shrink-0 min-[420px]:block" />
              {label}
            </span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-foreground">
              Em breve
            </span>
          </button>
        ) : (
          <Link
            key={provider}
            to="/automacao-instagram"
            search={
              active === provider
                ? true
                : { provider: provider === "instagram" ? undefined : provider }
            }
            activeOptions={{ explicitUndefined: true }}
            aria-current={active === provider ? "page" : undefined}
            className="flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg px-1 text-center text-xs font-semibold leading-tight text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-red-500 aria-[current=page]:bg-red-500/10 aria-[current=page]:text-foreground sm:gap-2 sm:px-3 sm:text-sm"
          >
            <Icon aria-hidden="true" className="size-4 shrink-0 sm:size-5" />
            {label}
          </Link>
        ),
      )}
    </nav>
  );
}
