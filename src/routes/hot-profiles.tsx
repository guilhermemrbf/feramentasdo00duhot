import { createFileRoute, redirect } from "@tanstack/react-router";
import { LegacyLocalWorkspace } from "@/components/hot-profiles/LegacyLocalWorkspace";
import { CloudWorkspace } from "@/components/hot-profiles/CloudWorkspace";
import { AppShell } from "@/components/AppShell";
import { ConnectComputer } from "@/components/hot-profiles/ConnectComputer";
import { WorkspaceMode } from "@/components/hot-profiles/WorkspaceMode";
import { usePlanAccess } from "@/components/access/PlatformAccessProvider";

export const Route = createFileRoute("/hot-profiles")({
  head: () => ({
    meta: [
      { property: "og:title", content: "Hot Profiles — Mousefy" },
      {
        property: "og:description",
        content: "Prepare seus perfis profissionais e organize o conteúdo inicial para Instagram.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Hot Profiles — Mousefy" },
      {
        name: "description",
        content: "Prepare seus perfis profissionais e organize o conteúdo inicial para Instagram.",
      },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { mode?: "local" | "cloud" } => ({
    mode: search.mode === "cloud" || search.mode === "local" ? search.mode : undefined,
  }),
  beforeLoad: ({ search }) => {
    if (!search.mode)
      throw redirect({ to: "/automacao-instagram", search: { tab: "contas" }, replace: true });
  },
  component: HotProfiles,
});

function HotProfiles() {
  const { mode } = Route.useSearch();
  const { canExecute, requirePlan } = usePlanAccess();
  return mode === "cloud" ? (
    <CloudWorkspace />
  ) : (
    <AppShell>
      <LegacyLocalWorkspace
        key={String(canExecute)}
        canExecute={canExecute}
        requirePlan={requirePlan}
        modeHeader={<WorkspaceMode mode="local" />}
        connectDialog={ConnectComputer}
      />
    </AppShell>
  );
}
