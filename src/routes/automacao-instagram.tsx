import { isSocialProviderAvailable } from "@/lib/social-availability";
import { NavIcon } from "@/components/NavIcon";
import { ReelDirectFlowFields } from "@/components/postkit/ReelDirectFlowFields";
import {
  createReelDirectFlow,
  parseReelDirectFlow,
  reelDirectKeyword,
  reelDirectLink,
} from "@/lib/reel-schedule-direct";
import { InstagramQueueCapacityPanel } from "@/components/postkit/InstagramQueueCapacityPanel";
import { instagramScheduleError } from "@/lib/instagram-publish-feedback";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { usePlanAccess, usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CalendarDays,
  ChevronDown,
  Clapperboard,
  CircleDashed,
  UserRoundPlus,
  LayoutGrid,
  CheckCircle2,
  Clock3,
  FileText,
  Instagram,
  Library,
  LayoutDashboard,
  LoaderCircle,
  MessageCircle,
  ListVideo,
  Repeat2,
  Plus,
  Settings2,
  Sparkles,
  Trophy,
  Users,
  Video,
  X,
  Youtube,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { WorkspaceGate, type Workspace } from "@/components/postkit/WorkspaceGate";
import { AppShell } from "@/components/AppShell";
import { SocialWorkspace } from "@/components/postkit/SocialWorkspace";
import { supabase } from "@/integrations/supabase/client";
import { InstagramLocalLogin } from "@/components/postkit/InstagramLocalLogin";
import {
  InstagramAccountTutorial,
  InstagramConnectWizard,
  resetInstagramConnectWizard,
} from "@/components/postkit/InstagramConnectWizard";
import { InstagramWorkspaceSetup } from "@/components/postkit/InstagramWorkspaceSetup";
import {
  InstagramConnectionDetails,
  type InstagramConnectionDetailsAccount,
} from "@/components/postkit/InstagramConnectionDetails";
import { InstagramAutomationReview } from "@/components/postkit/InstagramAutomationReview";
import { reviewAutomation, type StoriesChoice } from "@/lib/instagram-automation-review";
import { bridgeRequest, HOT_CONNECTION_KEY, type HotConnection } from "@/lib/hot-profiles";
import {
  findUpdatedInstagramAccount,
  INSTAGRAM_CONNECTION_CHANNEL,
  openInstagramAuthorization,
  type InstagramConnectionAccount,
} from "@/lib/instagram-connect";
import { startInstagramOAuth } from "@/lib/api/instagram-oauth.functions";
import type { InstagramAuthMode } from "@/lib/instagram-oauth.server";
import {
  enableInstagramWorker,
  getInstagramWorkerStatus,
} from "@/lib/api/instagram-worker.functions";
import { calendarDateInZone } from "@/lib/scheduling";
import { InstagramHistory } from "@/components/postkit/InstagramHistory";
import { InstagramDriveLibrary } from "@/components/postkit/InstagramDriveLibrary";
import { InstagramAccountCards } from "@/components/postkit/InstagramAccountCards";
import { InstagramDashboard } from "@/components/postkit/InstagramDashboard";
import {
  InstagramLibraryShelf,
  type ReelFolderOption,
} from "@/components/postkit/InstagramLibraryShelf";
import { getInstagramWorkspaceApp } from "@/lib/api/instagram-workspace-app.functions";
import { InstagramAnalytics } from "@/components/postkit/InstagramAnalytics";
import { InstagramOperations } from "@/components/postkit/InstagramOperations";
import { InstagramTopPosts } from "@/components/postkit/InstagramTopPosts";
import { WorkspaceSelect } from "@/components/ui/workspace-select";
import { InstagramLoops } from "@/components/postkit/InstagramLoops";
import { InstagramStories } from "@/components/postkit/InstagramStories";
import { InstagramProfileDrafts } from "@/components/postkit/InstagramProfileDrafts";
import { ScheduleDate } from "@/components/postkit/DailyTimeSlots";
import { ReelTimingFields } from "@/components/postkit/ReelTimingFields";
import { ReelCoverField } from "@/components/postkit/ReelCoverField";
import { uploadReelCovers } from "@/lib/reel-cover-upload";
import { ReelCaptionFields } from "@/components/postkit/ReelCaptionFields";
import type { PostkitDatabase } from "@/lib/postkit-database";
import {
  buildReelSchedule,
  reelTextSlots,
  type ReelText,
  reelLibraryOrder,
  captionWithHashtags,
  dailyReelTimes,
  maxDailyReels,
  maxReelsPerBatch,
  orderReelVideos,
  reelHashtags,
  type ReelOrder,
} from "@/lib/postkit-reel-batch";

const postkit = supabase as unknown as SupabaseClient<PostkitDatabase>;
type WorkspaceAppStatus = Awaited<ReturnType<typeof getInstagramWorkspaceApp>>;
type Provider = "instagram" | "tiktok" | "youtube";
type SocialSection = "overview" | "accounts" | "library" | "schedule";

export const Route = createFileRoute("/automacao-instagram")({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    provider?: Exclude<Provider, "instagram">;
    section?: SocialSection;
    tab?:
      | "dashboard"
      | "top-posts"
      | "conteudo"
      | "loops"
      | "perfis"
      | "biblioteca"
      | "contas"
      | "nova-conta"
      | "stories"
      | "publicacoes"
      | "historico"
      | "fila"
      | "analytics"
      | "alertas"
      | "config"
      | "direct";
    storyProgram?: string;
    storyAccount?: string;
    storyWorkspace?: string;
    storyAction?: "repeat_story_batch" | "new_story_batch";
  } => ({
    provider:
      (search.provider === "tiktok" || search.provider === "youtube") && isSocialProviderAvailable(search.provider) ? search.provider : undefined,
    section:
      search.section === "overview" ||
      search.section === "accounts" ||
      search.section === "library" ||
      search.section === "schedule"
        ? search.section
        : undefined,
    tab:
      search.tab === "dashboard" ||
      search.tab === "top-posts" ||
      search.tab === "conteudo" ||
      search.tab === "loops" ||
      search.tab === "perfis" ||
      search.tab === "contas" ||
      search.tab === "biblioteca" ||
      search.tab === "nova-conta" ||
      search.tab === "stories" ||
      search.tab === "publicacoes" ||
      search.tab === "historico" ||
      search.tab === "fila" ||
      search.tab === "analytics" ||
      search.tab === "alertas" ||
      search.tab === "config" ||
      search.tab === "direct"
        ? search.tab
        : undefined,
    storyProgram:
      typeof search.storyProgram === "string" && /^[a-f0-9-]{36}$/i.test(search.storyProgram)
        ? search.storyProgram
        : undefined,
    storyAccount:
      typeof search.storyAccount === "string" && /^[a-f0-9-]{36}$/i.test(search.storyAccount)
        ? search.storyAccount
        : undefined,
    storyWorkspace:
      typeof search.storyWorkspace === "string" && /^[a-f0-9-]{36}$/i.test(search.storyWorkspace)
        ? search.storyWorkspace
        : undefined,
    storyAction:
      search.storyAction === "repeat_story_batch" || search.storyAction === "new_story_batch"
        ? search.storyAction
        : undefined,
  }),
  head: ({ match }) => {
    const provider = match.search.provider;
    const network = getProviderLabel(provider ?? "instagram");
    const description =
      provider === undefined
        ? "Organize vídeos, legendas e prévias de agendamento para Instagram em um único lugar."
        : `Organize contas, vídeos e agendamentos para ${network}.`;
    return {
      meta: [
        { property: "og:title", content: `Automatic Post · ${network} — Mousefy` },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary_large_image" },
        { title: `Automatic Post · ${network} — Mousefy` },
        { name: "description", content: description },
      ],
    };
  },
  component: AutomacaoInstagram,
});

type Tab =
  | "analytics"
  | "alertas"
  | "top-posts"
  | "dashboard"
  | "perfis"
  | "nova-conta"
  | "contas"
  | "biblioteca"
  | "fila"
  | "stories"
  | "conteudo"
  | "config"
  | "historico"
  | "publicacoes"
  | "loops"
  | "direct";
const reelSteps = [
  { id: "videos", title: "Escolher vídeos" },
  { id: "content", title: "Legenda e capa" },
  { id: "timing", title: "Dias e horários" },
  { id: "review", title: "Revisar e agendar" },
] as const;
type ReelStep = (typeof reelSteps)[number]["id"];
const looseReelsFolder = "loose";

type VideoItem = {
  id: string;
  name: string;
  size: number;
  type: string;
  storagePath: string;
  status: string;
  importBatch: string | null;
  importFolder: string | null;
  importPosition: number | null;
  reelAccountId: string | null;
};
type QueueItem = ReelText & {
  reelPublishMode: "trial" | "standard";
  id: string;
  assetId: string;
  video: string;
  scheduledAt: string;
  date: string;
  time: string;
  textKey: string;
  accountId: string;
  accountName: string;
  directKeyword?: string;
  directUrl?: string;
};

const tabGroups = [
  {
    label: "Geral",
    items: [
      { id: "dashboard", label: "Visão geral", icon: LayoutDashboard },
      { id: "alertas", label: "Alertas e análises", icon: Activity },
      { id: "analytics", label: "Resultados", icon: BarChart3 },
      { id: "top-posts", label: "Melhores publicações", icon: Trophy },
    ],
  },
  {
    label: "Publicar",
    items: [
      { id: "fila", label: "Agendar Reels", icon: Clapperboard },
      { id: "direct", label: "Mousefy Direct", icon: MessageCircle },
      { id: "stories", label: "Stories", icon: CircleDashed },
      { id: "loops", label: "Repetir programação", icon: Repeat2 },
    ],
  },
  {
    label: "Organizar",
    items: [
      { id: "biblioteca", label: "Biblioteca de Reels", icon: Library },
      { id: "contas", label: "Contas conectadas", icon: Users },
      { id: "nova-conta", label: "Conectar nova conta", icon: Instagram },
      { id: "perfis", label: "Criador de contas", icon: UserRoundPlus },
      { id: "conteudo", label: "Legendas e hashtags", icon: FileText },
    ],
  },
  {
    label: "Acompanhar",
    items: [
      { id: "publicacoes", label: "Fila de publicações", icon: ListVideo },
      { id: "historico", label: "Histórico", icon: CheckCircle2 },
      { id: "config", label: "Configurações", icon: Settings2 },
    ],
  },
] as const;

const tabItems = tabGroups.flatMap(
  ({ items }) => [...items] as ReadonlyArray<{ id: Tab; label: string }>,
);

const shortcuts = [
  { id: "fila", icon: Clapperboard, hint: "Vídeos, legendas e horários" },
  {
    id: "nova-conta",
    icon: Instagram,
    hint: "Vincule seu Instagram",
  },
  { id: "stories", icon: CircleDashed, hint: "Importe, edite e agende" },
] as const;

const quickActions = [
  {
    tab: "contas",
    title: "Gerenciar contas",
    text: "Veja seus perfis do Instagram e adicione outros.",
    icon: Users,
    tone: "bg-primary/10 text-brand-red",
  },
  {
    tab: "perfis",
    title: "Criador de contas",
    text: "Deixe nome, foto e bio prontos para criar o perfil no Instagram.",
    icon: Plus,
    tone: "bg-primary/10 text-brand-red",
  },
] as const;

const networks = [
  { provider: "instagram", label: "Instagram", icon: Instagram },
  { provider: "tiktok", label: "TikTok", icon: TikTokIcon },
  { provider: "youtube", label: "YouTube Shorts", icon: Youtube },
] as const;

const socialSections = [
  { id: "overview", label: "Visão geral", icon: LayoutDashboard },
  { id: "accounts", label: "Contas", icon: Users },
  { id: "library", label: "Biblioteca", icon: Library },
  { id: "schedule", label: "Agendamento", icon: CalendarDays },
] as const;

function getProviderLabel(provider: Provider) {
  return networks.find((network) => network.provider === provider)?.label ?? "Instagram";
}

function TikTokIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M16.66 2c.34 2.48 1.73 3.96 4.14 4.12v3.02c-1.4.14-2.62-.32-4.04-1.16v5.66c0 7.2-7.85 9.45-11.01 4.29C3.72 14.62 4.96 8.8 11.49 8.57v3.19c-.5.08-.99.2-1.47.36-1.41.47-2.21 1.35-1.99 2.9.43 2.98 5.89 3.86 5.43-1.97V2z" />
    </svg>
  );
}

function NetworkNavigation({ active }: { active: Provider }) {
  return (
    <nav
      aria-label="Redes do Automatic Post"
      className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-card p-1 sm:max-w-2xl"
    >
      {networks.map(({ provider, label, icon: Icon }) =>
        provider !== "instagram" && !isSocialProviderAvailable(provider) ? (
          <button
            key={provider}
            type="button"
            disabled
            aria-disabled="true"
            className="flex min-h-12 min-w-0 cursor-not-allowed flex-col items-center justify-center gap-1 rounded-lg px-1 text-center text-xs font-medium leading-tight text-muted-foreground sm:flex-row sm:gap-2 sm:text-sm"
          >
            <span className="flex items-center gap-1"><Icon aria-hidden="true" className="hidden size-4 shrink-0 min-[420px]:block" />{label}</span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-foreground">Em breve</span>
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
      ))}
    </nav>
  );
}

function SocialWorkspacePage({
  provider,
  section,
  workspace,
  workspaceControls,
}: {
  provider: Exclude<Provider, "instagram">;
  section: SocialSection;
  workspace?: Workspace;
  workspaceControls?: ReactNode;
}) {
  const navigate = Route.useNavigate();
  const label = getProviderLabel(provider);
  const onSection = (next: SocialSection) => {
    if (next !== section) void navigate({ search: { provider, section: next } });
  };
  return (
    <AppShell
      workspaceNavigation={(closeMenu) => (
        <nav
          aria-label={`Seções de ${label}`}
          className="workspace-sidebar-subnav automatic-subnav"
        >
          <div className="automatic-subgroup">
            {socialSections.map(({ id, label: sectionLabel, icon: Icon }) => (
              <Link
                key={id}
                to="/automacao-instagram"
                search={{ provider, section: id }}
                onClick={closeMenu}
                aria-current={section === id ? "page" : undefined}
                className={`tool-nav-link w-full text-left ${section === id ? "is-active" : ""}`}
              >
                <NavIcon name={id} icon={Icon} size="small" />
                {sectionLabel}
              </Link>
            ))}
          </div>
        </nav>
      )}
    >
      <div className="automatic-workspace">{workspaceControls}</div>
      <main className="mx-auto w-full min-w-0 max-w-[1600px] space-y-4 px-4 py-3 sm:px-6 sm:py-5">
        <NetworkNavigation active={provider} />
        <nav
          aria-label={`Atalhos de ${label}`}
          className="grid grid-cols-2 gap-2 min-[900px]:hidden"
        >
          {socialSections.map(({ id, label: sectionLabel, icon: Icon }) => (
            <Link
              key={id}
              to="/automacao-instagram"
              search={{ provider, section: id }}
              aria-current={section === id ? "page" : undefined}
              className="flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-2 text-sm font-medium hover:border-red-500 aria-[current=page]:border-red-500 aria-[current=page]:bg-red-500/10"
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              {sectionLabel}
            </Link>
          ))}
        </nav>
        {workspace ? (
          <SocialWorkspace
            key={`${provider}:${workspace.id}`}
            provider={provider}
            workspaceId={workspace.id}
            section={section}
            onSection={onSection}
          />
        ) : (
          <div className="rounded-xl border border-border bg-card p-4">
            <h1 className="font-display text-xl font-semibold">{label}</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Acesse o Automatic Post com um plano que permita gerenciar contas e publicações.
            </p>
          </div>
        )}
      </main>
    </AppShell>
  );
}

function AutomacaoInstagram() {
  const { provider, section = "overview", tab, storyWorkspace } = Route.useSearch();
  const { canExecute } = usePlanAccess();
  const { isLoading, isError, refresh } = usePlatformAccess();
  if (isLoading || isError) {
    return (
      <AppShell dashboard="instagram">
        <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6">
          {isError ? (
            <p role="alert" className="rounded-xl border border-border bg-card p-4 text-sm">
              Não foi possível confirmar seu acesso ao Automatic Post.
              <button
                type="button"
                className="ml-2 min-h-10 font-semibold text-brand-red underline"
                onClick={() => void refresh()}
              >
                Tentar novamente
              </button>
            </p>
          ) : (
            <p role="status" className="text-sm text-muted-foreground">
              Verificando seu acesso ao Automatic Post…
            </p>
          )}
        </main>
      </AppShell>
    );
  }
  if (!canExecute) {
    if (provider) return <SocialWorkspacePage provider={provider} section={section} />;

    return (
      <InstagramWorkspacePage
        key="visit"
        workspace={{
          id: "00000000-0000-0000-0000-000000000000",
          name: "Sua operação",
          timezone: "America/Sao_Paulo",
          owner_id: "",
        }}
        workspaceControls={null}
        initialTab={tab}
        app={{
          mode: "missing",
          appId: "",
          configId: "",
          callbackUrl: "",
          platformAppConfigured: false,
          canManage: false,
        }}
        onAppSaved={async () => {}}
        visiting
      />
    );
  }
  return (
    <WorkspaceGate
      preferredWorkspaceId={!provider && tab === "stories" ? storyWorkspace : undefined}
    >
      {(workspace, workspaceControls) =>
        provider ? (
          <SocialWorkspacePage
            provider={provider}
            section={section}
            workspace={workspace}
            workspaceControls={workspaceControls}
          />
        ) : (
          <InstagramWorkspaceEntry
            key={workspace.id}
            workspace={workspace}
            workspaceControls={workspaceControls}
            initialTab={tab}
          />
        )
      }
    </WorkspaceGate>
  );
}

function InstagramWorkspaceEntry({
  workspace,
  workspaceControls,
  initialTab,
}: {
  workspace: Workspace;
  workspaceControls: ReactNode;
  initialTab?: Tab;
}) {
  const [app, setApp] = useState<WorkspaceAppStatus>();
  const [loadingError, setLoadingError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void getInstagramWorkspaceApp({ data: { workspaceId: workspace.id } })
      .then((result) => {
        if (active) setApp(result);
      })
      .catch(() => {
        if (active) setLoadingError(true);
      });
    return () => {
      active = false;
    };
  }, [workspace.id, attempt]);

  if (app) {
    return (
      <InstagramWorkspacePage
        workspace={workspace}
        workspaceControls={workspaceControls}
        initialTab={initialTab}
        app={app}
        onAppSaved={async () => {
          const updated = await getInstagramWorkspaceApp({ data: { workspaceId: workspace.id } });
          if (updated.mode !== "own") throw new Error("App Meta indisponível.");
          setApp(updated);
        }}
      />
    );
  }

  return (
    <AppShell dashboard="instagram">
      {workspaceControls}
      <main className="mx-auto w-full max-w-5xl space-y-4 px-4 py-5 sm:px-6">
        <NetworkNavigation active="instagram" />
        <header className="tool-section-heading rounded-xl border border-border px-4 py-4 sm:px-5">
          <p className="mb-1 text-xs font-semibold text-brand-red">Automação Instagram</p>
          <h1 className="font-display text-2xl font-semibold">Conectar Instagram</h1>
        </header>
        {loadingError ? (
          <div role="alert" className="rounded-xl border border-border bg-card p-4 text-sm">
            Não foi possível verificar a configuração da conexão do Instagram.
            <button
              type="button"
              className="ml-2 min-h-10 font-semibold text-brand-red underline"
              onClick={() => {
                setLoadingError(false);
                setAttempt((value) => value + 1);
              }}
            >
              Tentar novamente
            </button>
          </div>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            Verificando a conexão do Instagram…
          </p>
        )}
      </main>
    </AppShell>
  );
}

function InstagramWorkspacePage({
  workspace,
  workspaceControls,
  initialTab,
  app,
  onAppSaved,
  visiting = false,
}: {
  workspace: Workspace;
  workspaceControls: ReactNode;
  initialTab?: Tab;
  app: WorkspaceAppStatus;
  onAppSaved: () => Promise<void>;
  visiting?: boolean;
}) {
  const { requirePlan } = usePlanAccess();
  const { user } = usePlatformAccess();
  const navigate = Route.useNavigate();
  const storyNotice = Route.useSearch();
  const queryClient = useQueryClient();
  const [requestedTab, setActiveTab] = useState<Tab>(initialTab ?? "dashboard");
  const [showSections, setShowSections] = useState(false);
  const [appSetupOpen, setAppSetupOpen] = useState(false);
  const [isolatedLogin, setIsolatedLogin] = useState(false);
  const [connectionTarget, setConnectionTarget] = useState<"reels" | "stories">("reels");
  const loginAccountsBefore = useRef<InstagramConnectionAccount[]>([]);
  const loginLock = useRef(false);
  const pendingAttempt = useRef<string | null>(null);
  const confirmedInstagramIds = useRef<string[]>([]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [openedAccountId, setOpenedAccountId] = useState("");
  const connectAccountButton = useRef<HTMLButtonElement>(null);
  const [analyticsAccountId, setAnalyticsAccountId] = useState("");
  const [queueAccountId, setQueueAccountId] = useState("");
  const [accountReelFlow, setAccountReelFlow] = useState(false);
  const [reelStep, setReelStep] = useState<ReelStep>("videos");
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const showReelStep = (step: ReelStep) => {
    setReelStep(step);
    requestAnimationFrame(() => stepHeading.current?.focus());
  };
  const setTab = (next: Tab, target: "reels" | "stories" = "reels") => {
    setShowSections(false);
    setAppSetupOpen(false);
    if (next === "nova-conta") {
      setConnectionTarget(target);
    }
    if (next !== "nova-conta" && connectionProgress?.step === "success")
      setConnectionProgress(null);
    if (next === "biblioteca") setLibraryOpen(false);
    if (next === "fila" && tab !== "fila") setReelStep("videos");
    if (next === "analytics") setAnalyticsAccountId("");
    if (next === "publicacoes") setQueueAccountId("");
    if (next === "contas" || next === "dashboard" || next === "nova-conta")
      setAccountReelFlow(false);
    setActiveTab(next);
    if (next !== initialTab) {
      void navigate({ search: { tab: next }, replace: true });
    }
  };
  const [storyAccount, setStoryAccount] = useState<{
    id: string;
    request: string;
    productUrl: string | null;
  }>();
  useEffect(() => {
    setActiveTab(initialTab ?? "dashboard");
    setAppSetupOpen(false);
  }, [initialTab]);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [videoRefresh, setVideoRefresh] = useState(0);
  const [covers, setCovers] = useState(() => new Map<string, File>());
  const [coverVideoId, setCoverVideoId] = useState("");
  const [useSharedCover, setUseSharedCover] = useState(false);
  const [sharedCover, setSharedCover] = useState<File | null>(null);
  const uploadedCovers = useRef(new WeakMap<File, { workspace: string; id: string }>());
  function resetCovers() {
    setCovers(new Map());
    setCoverVideoId("");
    setUseSharedCover(false);
    setSharedCover(null);
  }
  function changeSharedCover(file: File | null) {
    setReviewConfirmed(false);
    setSharedCover(file);
  }
  function changeCover(assetId: string, file: File | null) {
    setReviewConfirmed(false);
    setCovers((previous) => {
      const next = new Map(previous);
      if (file) next.set(assetId, file);
      else next.delete(assetId);
      return next;
    });
  }
  const [reelTextDrafts, setReelTextDrafts] = useState(() => new Map<string, Partial<ReelText>>());
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [sharedDirect, setSharedDirect] = useState(false);
  const [directFlow, setDirectFlow] = useState(createReelDirectFlow);
  const [caption, setCaption] = useState("");
  const [hashtags, setHashtags] = useState("");
  const [trialReels, setTrialReels] = useState(false);
  const [reelMode, setReelMode] = useState<"single" | "batch">("batch");
  const [singleVideoId, setSingleVideoId] = useState("");
  const [singleTime, setSingleTime] = useState("18:00");
  const [batchOrder, setBatchOrder] = useState<ReelOrder>("numeric");
  const [sourceFolder, setSourceFolder] = useState("");
  const [firstComment, setFirstComment] = useState("");
  const [reviewPage, setReviewPage] = useState(0);
  const [quantity, setQuantity] = useState<number | null>(null);
  const [startDate, setStartDate] = useState(() => calendarDateInZone(workspace.timezone, 1));
  const [times, setTimes] = useState(() => dailyReelTimes(10));
  const [intervalMinutes, setIntervalMinutes] = useState(120);
  const [notice, setNotice] = useState("");
  const [connectedAccounts, setConnectedAccounts] = useState<InstagramConnectionDetailsAccount[]>(
    [],
  );
  const [extraReelIds, setExtraReelIds] = useState<Record<string, string[]>>({});
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [queueSaved, setQueueSaved] = useState(false);
  const [previewSettings, setPreviewSettings] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [savingQueue, setSavingQueue] = useState(false);
  const savingQueueLock = useRef(false);
  const [scheduleFeedback, setScheduleFeedback] = useState("");
  const [reelCancelFeedback, setReelCancelFeedback] = useState("");
  const [showLocalLogin, setShowLocalLogin] = useState(false);
  const [pendingLogin, setPendingLogin] = useState<{ mode: InstagramAuthMode; analytics: boolean }>(
    { mode: "instagram_unified_login", analytics: false },
  );
  const [accountRefresh, setAccountRefresh] = useState(0);
  const [loginWaiting, setLoginWaiting] = useState(false);
  const [connectionProgress, setConnectionProgress] = useState<
    | { step: "verifying" }
    | { step: "error"; message: string }
    | { step: "success"; id: string; username: string }
    | null
  >(null);
  const connectionHeading = useRef<HTMLHeadingElement>(null);
  const connectionStep = connectionProgress?.step;
  const activeConnectionStep =
    connectionStep === "success"
      ? 3
      : connectionStep === "verifying"
        ? 2
        : loginWaiting || connectionStep === "error"
          ? 1
          : 0;
  useEffect(() => {
    if (requestedTab === "nova-conta" && (connectionStep || loginWaiting))
      connectionHeading.current?.focus();
  }, [requestedTab, connectionStep, loginWaiting]);
  const storiesChoice: StoriesChoice = "skip";
  const storyReviewCount = 0;
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  useEffect(() => {
    if (!loginWaiting) return;
    const interval = window.setInterval(() => setAccountRefresh((value) => value + 1), 5000);
    const refresh = () => setAccountRefresh((value) => value + 1);
    window.addEventListener("focus", refresh);
    const channel =
      typeof window.BroadcastChannel === "undefined"
        ? null
        : new window.BroadcastChannel(INSTAGRAM_CONNECTION_CHANNEL);
    if (channel) {
      channel.onmessage = ({ data }) => {
        if (
          data?.type !== "oauth-result" ||
          typeof data.id !== "string" ||
          !/^[\da-f-]{36}$/i.test(data.id) ||
          typeof data.success !== "boolean"
        )
          return;
        if (pendingAttempt.current && data.attemptId !== pendingAttempt.current) return;
        if (data.connection?.workspaceId && data.connection.workspaceId !== workspace.id) return;
        if (
          data.connection?.workspaceId === workspace.id &&
          Array.isArray(data.connection.instagramAccountIds)
        ) {
          confirmedInstagramIds.current = data.connection.instagramAccountIds.filter(
            (id: unknown): id is string => typeof id === "string" && /^\d+$/.test(id),
          );
        }
        refresh();
        if (data.success) {
          setConnectionProgress({ step: "verifying" });
          setNotice("");
        } else {
          setLoginWaiting(false);
          setNotice("");
          setConnectionProgress({
            step: "error",
            message:
              data.reason === "meta_denied"
                ? "A autorização foi cancelada ou negada. Abra o Instagram novamente para confirmar o acesso."
                : data.reason === "plan_quota"
                  ? "O limite de contas do Instagram foi atingido. Autorize menos perfis, libere uma vaga ou confira os planos."
                  : "O Mousefy não conseguiu confirmar a autorização. Tente novamente com a conta profissional que deseja conectar.",
          });
        }
        channel.postMessage({ type: "ack", id: data.id });
      };
    }
    const timeout = window.setTimeout(() => {
      setLoginWaiting(false);
      setNotice("");
      setConnectionProgress({
        step: "error",
        message: "O tempo de conexão terminou. Abra uma nova autorização para continuar.",
      });
    }, 600000);
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(timeout);
      window.removeEventListener("focus", refresh);
      channel?.close();
    };
  }, [loginWaiting, workspace.id]);
  const [connecting, setConnecting] = useState<InstagramAuthMode | null>(null);
  const [workerStatus, setWorkerStatus] = useState<"checking" | "active" | "inactive" | "unknown">(
    "checking",
  );
  const [activatingWorker, setActivatingWorker] = useState(false);
  const [selectedVideoIds, setSelectedVideoIds] = useState<string[] | null>(null);
  const [legacySourceId, setLegacySourceId] = useState("");
  const [linkingVideos, setLinkingVideos] = useState(false);
  const [repeatVideos, setRepeatVideos] = useState(false);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const cancelReelSchedule = async (target: { id: string; username: string }) => {
    if (savingQueueLock.current || !window.confirm(
      "Cancelar todos os Reels pendentes agendados de @" + target.username +
      "? Esta ação não altera Loops. Reels em processamento ainda podem ser publicados; os arquivos e o histórico serão preservados."
    )) return;
    savingQueueLock.current = true;
    setSavingQueue(true);
    setReelCancelFeedback("");
    try {
      const { data, error } = await postkit.rpc("cancel_reel_schedule", {
        p_workspace: workspace.id,
        p_account: target.id,
      });
      if (error) throw error;
      setReelCancelFeedback(data ? data + " Reels de @" + target.username + " cancelados." : "Não há Reels agendados pendentes de @" + target.username + " para cancelar (Loops não incluídos).");
      refreshPublicationQueue();
    } catch {
      setReelCancelFeedback("Não foi possível confirmar o cancelamento. Confira a fila antes de tentar novamente.");
    } finally {
      savingQueueLock.current = false;
      setSavingQueue(false);
    }
  };
  const refreshPublicationQueue = () => {
    setHistoryRefresh((value) => value + 1);
    void queryClient.invalidateQueries({ queryKey: ["mousehot-postkit-queue"] });
    void queryClient.invalidateQueries({ queryKey: ["instagram-queue-capacity"] });
  };
  const [accountsLoaded, setAccountsLoaded] = useState(visiting);
  const [accountsLoadError, setAccountsLoadError] = useState("");
  const [videosLoaded, setVideosLoaded] = useState(visiting);
  const reviewHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (visiting || loginWaiting) return;
    const refresh = () => {
      if (!document.hidden) setAccountRefresh((value) => value + 1);
    };
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [visiting, loginWaiting]);

  useEffect(() => {
    if (visiting) return;
    let active = true;
    void postkit
      .from("instagram_accounts")
      .select(
        "id,username,display_name,account_type,connection_status,last_verified_at,instagram_user_id,scopes,token_expires_at,connected_at,created_at,profile_picture_url",
      )
      .eq("workspace_id", workspace.id)
      .eq("connection_status", "connected")
      .then(({ data: rows, error }) => {
        const data = (rows ?? []).filter((row) => row.connection_status === "connected");
        if (!active) return;
        if (error) {
          setAccountsLoadError("Não foi possível carregar suas contas do Instagram.");
        } else {
          setAccountsLoadError("");
          setAccountsLoaded(true);
          setConnectedAccounts((prior) => JSON.stringify(prior) === JSON.stringify(data) ? prior : data);
          const keep = (id: string) => data.some((row) => row.id === id) ? id : "";
          setAnalyticsAccountId(keep);
          setQueueAccountId(keep);
          setOpenedAccountId(keep);
          if (loginWaiting && (!pendingAttempt.current || confirmedInstagramIds.current.length)) {
            const added = findUpdatedInstagramAccount(
              data ?? [],
              loginAccountsBefore.current,
              confirmedInstagramIds.current,
            );
            if (added) {
              resetInstagramConnectWizard(workspace.id);
              setLoginWaiting(false);
              resetReelDraft(added.id);
              setConnectionProgress({ step: "success", id: added.id, username: added.username });
              const refreshed = loginAccountsBefore.current.some((item) => item.id === added.id);
              setNotice(
                refreshed
                  ? `A autorização de @${added.username} foi renovada. Nenhum perfil novo foi adicionado. Para adicionar outra conta, selecione o outro perfil na Meta.`
                  : `@${added.username} conectada no Mousefy.`,
              );
              void queryClient.invalidateQueries({
                queryKey: ["mousehot-postkit-accounts", user?.id, workspace.id],
              });
              void queryClient.invalidateQueries({
                queryKey: ["mousehot-instagram-dashboard-accounts", user?.id, workspace.id],
              });
            }
          }
          setSelectedAccountId((current) => current ? keep(current) : data[0]?.id ?? "");
        }
      });
    return () => {
      active = false;
    };
  }, [workspace.id, accountRefresh, loginWaiting, visiting, queryClient, user?.id]);

  useEffect(() => {
    if (visiting) return;
    let active = true;
    async function load() {
      const entries: VideoItem[] = [];
      const size = 500;
      for (let start = 0; active; start += size) {
        const { data, error } = await postkit
          .from("media_assets")
          .select(
            "id,original_filename,size_bytes,mime_type,storage_path,status,import_batch_id,import_folder,import_position,reel_account_id",
          )
          .eq("workspace_id", workspace.id)
          .is("archived_at", null)
          .not("storage_path", "like", workspace.id + "/story-auto/%")
          .not("storage_path", "like", "drive/story/%")
          .in("mime_type", ["video/mp4", "video/quicktime"])
          .in("status", ["uploaded", "ready"])
          .order("created_at", { ascending: false })
          .order("id")
          .range(start, start + size - 1);
        if (error || !data) throw error ?? new Error("Library unavailable");
        for (const asset of data) {
          entries.push({
            id: asset.id,
            name: asset.original_filename,
            size: Number(asset.size_bytes),
            type: asset.mime_type,
            storagePath: asset.storage_path,
            status: asset.status,
            importBatch: asset.import_batch_id,
            importFolder: asset.import_folder,
            importPosition: asset.import_position,
            reelAccountId: asset.reel_account_id,
          });
        }
        if (data.length < size) break;
      }
      if (active) {
        setVideos(entries);
        setVideosLoaded(true);
      }
    }
    void load().catch(() => {
      if (active)
        setNotice(
          "Não foi possível carregar seus vídeos. Atualize a página para tentar novamente.",
        );
    });
    return () => {
      active = false;
    };
  }, [workspace.id, videoRefresh, visiting]);

  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get("instagram");
    if (result === "connected") {
      setActiveTab("contas");
      setNotice("Confira o status do perfil em Contas conectadas.");
    }
    if (result === "insights_not_granted") {
      setActiveTab("analytics");
      setNotice(
        "A Meta ainda não concedeu acesso às métricas. Confira a permissão na próxima autorização.",
      );
    }
    if (result === "connection_failed") {
      setActiveTab("nova-conta");
      const reason = new URLSearchParams(window.location.search).get("instagram_reason");
      const reasonLabels: Record<string, string> = {
        meta_denied: "a Meta não concluiu a autorização",
        state_validation: "a validação de segurança da autorização",
        authorization_code_missing: "o código de autorização retornado pela Meta",
        workspace_access: "o acesso ao espaço de trabalho",
        workspace_app_changed: "a validação do app Meta da operação",
        facebook_code_exchange: "a troca do código de autorização do Facebook",
        facebook_token_missing: "o retorno do token temporário do Facebook",
        facebook_token_exchange: "a troca pelo token de longa duração do Facebook",
        facebook_long_token_missing: "o retorno do token de longa duração do Facebook",
        facebook_pages_lookup: "a busca pelas Páginas do Facebook",
        facebook_pages_empty: "a Meta não retornou Páginas acessíveis para esta conta",
        facebook_page_token_missing: "o token de acesso das Páginas autorizadas",
        instagram_not_linked_to_page:
          "a conta profissional não apareceu vinculada às Páginas autorizadas",
        facebook_instagram_profile_lookup: "a leitura dos dados da conta profissional do Instagram",
        unified_code_exchange: "a troca do código do Login Unificado",
        unified_grant: "a validação do acesso concedido pelo Instagram",
        unified_permissions: "a confirmação das permissões de perfil e publicação",
        unified_account_lookup: "a busca das contas compartilhadas pela Meta",
        unified_business_lookup: "a identificação do portfólio autorizado na Meta",
        no_linked_account: "a busca por Instagram profissional vinculado a uma Página",
        plan_quota:
          "o limite de perfis desta operação. Volte à Meta e selecione menos perfis ou libere uma vaga",
        account_save: "o salvamento da conta do Instagram",
        token_save: "o armazenamento seguro da autorização",
        account_activation: "a ativação da conta no sistema",
        server_configuration_or_unexpected: "uma configuração do servidor ou erro inesperado",
      };
      const detail = reason
        ? (reasonLabels[reason] ?? "uma etapa não identificada")
        : "uma etapa não identificada";
      setConnectionProgress({
        step: "error",
        message: `A conexão parou em ${detail}. Tente novamente.`,
      });
    }
  }, []);

  const platformMetaUnavailable = app.mode === "legacy" && !app.platformAppConfigured;
  const platformMetaMessage =
    "O app Meta já está vinculado a esta operação. Faltam as credenciais do app no servidor para abrir a autorização.";
  const continueConnectedAccount = () => {
    if (connectionProgress?.step !== "success") return;
    const { id } = connectionProgress;
    if (connectionTarget === "stories") {
      setStoryAccount({ id, request: crypto.randomUUID(), productUrl: null });
      setTab("stories");
    } else {
      openAccountLibrary(id);
    }
    setConnectionProgress(null);
  };
  const connectInstagram = async (mode: InstagramAuthMode, analytics = false) => {
    if (!requirePlan()) return;
    if (platformMetaUnavailable) {
      setNotice(platformMetaMessage);
      return;
    }
    if (loginLock.current || loginWaiting || !accountsLoaded || accountsLoadError) return;
    loginLock.current = true;
    setConnecting(mode);
    setNotice("");
    setConnectionProgress(null);
    loginAccountsBefore.current = connectedAccounts.map((account) => ({ ...account }));
    confirmedInstagramIds.current = [];
    pendingAttempt.current = null;
    try {
      setPendingLogin({ mode, analytics });
      const authorize = () =>
        startInstagramOAuth({ data: { workspaceId: workspace.id, mode, analytics } });
      if (isolatedLogin) {
        const saved = sessionStorage.getItem(HOT_CONNECTION_KEY);
        if (!saved) {
          setShowLocalLogin(true);
          setNotice(
            "Pareie o conector abaixo ou desmarque a sessão isolada para conectar neste navegador.",
          );
          return;
        }
        const connection = JSON.parse(saved) as HotConnection;
        await bridgeRequest(connection, "/v1/instagram-login", await authorize());
      } else {
        await openInstagramAuthorization(
          () => window.open("about:blank", "_blank"),
          async () => {
            const result = await authorize();
            if (mode === "instagram_unified_login" && typeof BroadcastChannel !== "undefined")
              pendingAttempt.current = result.attemptId ?? null;
            setLoginWaiting(true);
            return result;
          },
        );
        setNotice("Autorização aberta em outra aba. Volte aqui após confirmar o acesso.");
        return;
      }
      setShowLocalLogin(false);
      setLoginWaiting(true);
      setNotice(
        "Autorização aberta. Entre no perfil desejado no Instagram e confirme o acesso solicitado.",
      );
    } catch (error) {
      setLoginWaiting(false);
      const message =
        error instanceof Error
          ? error.message
          : "Não foi possível abrir a autorização. Tente novamente.";
      setConnectionProgress({ step: "error", message });
      if (requestedTab !== "nova-conta") setNotice(message);
      if (isolatedLogin) setShowLocalLogin(true);
    } finally {
      loginLock.current = false;
      setConnecting(null);
    }
  };

  const formattedSize = (bytes: number) =>
    bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} KB`
      : `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;

  const timeSlots = useMemo(
    () =>
      times
        .split(",")
        .map((value) => value.trim())
        .filter((value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value))
        .filter((value, index, all) => all.indexOf(value) === index)
        .sort(),
    [times],
  );

  const readyAccounts = connectedAccounts;
  useEffect(() => {
    if (accountsLoaded && !accountsLoadError && !selectedAccountId && !savingQueue) {
      resetReelDraft(readyAccounts[0]?.id ?? "");
      setLibraryOpen(false);
    }
  }, [accountsLoaded, accountsLoadError, selectedAccountId, readyAccounts, savingQueue]);
  const tab = requestedTab;
  const reelAccount = readyAccounts.find((account) => account.id === selectedAccountId);
  const libraryAccount = libraryOpen
    ? connectedAccounts.find((account) => account.id === selectedAccountId)
    : undefined;
  const openedAccount = readyAccounts.find((account) => account.id === openedAccountId);
  const libraryBusy = linkingVideos || savingQueue;
  const videosByAccount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const video of videos) {
      if (video.reelAccountId) {
        counts.set(video.reelAccountId, (counts.get(video.reelAccountId) ?? 0) + 1);
      }
    }
    return counts;
  }, [videos]);
  const accountVideos = useMemo(
    () => reelLibraryOrder(videos.filter((video) => video.reelAccountId === selectedAccountId)),
    [selectedAccountId, videos],
  );
  const folders = useMemo(() => {
    const batches = new Map<string, ReelFolderOption>();
    let looseCount = 0;
    for (const video of accountVideos) {
      if (!video.importBatch) {
        looseCount++;
        continue;
      }
      const existing = batches.get(video.importBatch);
      if (existing) existing.count++;
      else {
        batches.set(video.importBatch, {
          value: video.importBatch,
          label: video.importFolder ?? "Pasta importada",
          count: 1,
        });
      }
    }
    return [
      { value: "", label: "Todos os vídeos", count: accountVideos.length },
      { value: looseReelsFolder, label: "Sem pasta", count: looseCount },
      ...batches.values(),
    ];
  }, [accountVideos]);
  const libraryVideos = useMemo(() => {
    if (!sourceFolder) return accountVideos;
    return accountVideos.filter(
      (video) => (video.importBatch ?? looseReelsFolder) === sourceFolder,
    );
  }, [accountVideos, sourceFolder]);
  const selectedIds = selectedVideoIds && new Set(selectedVideoIds);
  const reelVideos = selectedIds
    ? libraryVideos.filter((video) => selectedIds.has(video.id))
    : libraryVideos;

  const legacySources = useMemo(() => {
    const sources = new Map<string, { name: string; batch: boolean; count: number }>();
    for (const video of videos) {
      if (video.reelAccountId) continue;
      const id = video.importBatch ?? video.id;
      const source = sources.get(id);
      if (source) source.count++;
      else
        sources.set(id, {
          name: video.importFolder ?? video.name,
          batch: !!video.importBatch,
          count: 1,
        });
    }
    return sources;
  }, [videos]);

  const linkLegacyVideos = async () => {
    const source = legacySources.get(legacySourceId);
    if (!reelAccount || !source || linkingVideos) return;
    setLinkingVideos(true);
    try {
      const { count, error } = await postkit
        .from("media_assets")
        .update({ reel_account_id: reelAccount.id }, { count: "exact" })
        .eq("workspace_id", workspace.id)
        .eq(source.batch ? "import_batch_id" : "id", legacySourceId)
        .is("reel_account_id", null)
        .is("archived_at", null)
        .in("mime_type", ["video/mp4", "video/quicktime"])
        .in("status", ["uploaded", "ready"]);
      if (error || count !== source.count) {
        setNotice(
          error?.message.includes("reel_media_used_by_another_account")
            ? "Um vídeo deste grupo já foi publicado ou agendado para outra conta. Confira o histórico antes de vincular."
            : "Não foi possível vincular. Atualize a página e confira se os vídeos ainda estão sem conta.",
        );
        return;
      }
      setVideos((current) =>
        current.map((video) =>
          !video.reelAccountId && (source.batch ? video.importBatch : video.id) === legacySourceId
            ? { ...video, reelAccountId: reelAccount.id }
            : video,
        ),
      );
      setLegacySourceId("");
      setNotice(`Vínculo concluído para @${reelAccount.username}.`);
    } catch {
      setNotice("Não foi possível confirmar o vínculo. Atualize a Biblioteca para conferir.");
    } finally {
      setLinkingVideos(false);
    }
  };

  const chooseReelAccount = (id: string) => {
    if (id === selectedAccountId || libraryBusy) return;
    resetReelDraft(id);
  };

  function resetReelDraft(id: string) {
    setTrialReels(false);
    setSelectedAccountId(id);
    setExtraReelIds({});
    setSharedDirect(false);
    setDirectFlow(createReelDirectFlow());
    setReviewConfirmed(false);
    setCaption("");
    setHashtags("");
    setFirstComment("");
    setStartDate(calendarDateInZone(workspace.timezone, 1));
    setSingleTime("18:00");
    setTimes(dailyReelTimes(10));
    setIntervalMinutes(120);
    setSourceFolder("");
    setSelectedVideoIds(null);
    setSingleVideoId("");
    setBatchOrder("numeric");
    setLegacySourceId("");
    setQuantity(null);
    setReelTextDrafts(new Map());
    resetCovers();
    setQueue([]);
    setQueueSaved(false);
    setPreviewError("");
  }

  const openAccount = (id: string) => {
    setOpenedAccountId(id);
    setTab("contas");
  };
  const operationActions = {
    onAccounts: (id?: string) => {
      if (id && readyAccounts.some((account) => account.id === id)) openAccount(id);
      else setTab("contas");
    },
    onResults: (id: string) => {
      setTab("analytics");
      setAnalyticsAccountId(id);
    },
    onQueue: () => setTab("publicacoes"),
  };
  const startAccountReels = (id: string) => {
    chooseReelAccount(id);
    setAccountReelFlow(true);
    setReelMode("batch");
    setTab("fila");
  };

  const openAccountLibrary = (id: string) => {
    if (libraryBusy) return;
    chooseReelAccount(id);
    setAccountReelFlow(true);
    setLibraryOpen(true);
    setActiveTab("biblioteca");
    if (initialTab !== "biblioteca") {
      void navigate({ search: { tab: "biblioteca" }, replace: true });
    }
  };

  const selectFolder = (id: string) => {
    setSourceFolder(id);
    setSelectedVideoIds(null);
    setSingleVideoId("");
    setBatchOrder("numeric");
    setQuantity(null);
  };
  const scheduleVideos =
    reelMode === "batch" ? reelVideos : libraryVideos.filter((video) => video.id === singleVideoId);
  const coverVideo = scheduleVideos.find((item) => item.id === coverVideoId) ?? scheduleVideos[0];
  const sharedCoverEnabled = reelMode === "batch" && useSharedCover;
  const commonBatch = scheduleVideos[0]?.importBatch;
  const useFolderOrder =
    !!commonBatch && scheduleVideos.every((video) => video.importBatch === commonBatch);
  const reelsPerAccount =
    reelMode === "single"
      ? 1
      : Math.max(1, Math.min(maxReelsPerBatch, Math.floor(quantity ?? reelVideos.length)));
  const scheduleTimes = reelMode === "single" ? [singleTime].filter(Boolean) : timeSlots;
  const slotsPerDay = scheduleTimes.length;
  const daysInBatch = slotsPerDay ? Math.ceil(reelsPerAccount / slotsPerDay) : 0;
  const agendaNow = new Date();
  const agendaClock = new Intl.DateTimeFormat("pt-BR", {
    timeZone: workspace.timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const pastTimeToday =
    startDate === calendarDateInZone(workspace.timezone, 0, agendaNow)
      ? scheduleTimes
          .slice(0, reelsPerAccount)
          .find((time) => time <= agendaClock.format(agendaNow))
      : undefined;
  const timezoneLabel =
    new Intl.DateTimeFormat("pt-BR", { timeZone: workspace.timezone, timeZoneName: "long" })
      .formatToParts(agendaNow)
      .find((part) => part.type === "timeZoneName")?.value ?? workspace.timezone;
  const otherProfiles = reelMode === "batch" && reelAccount
    ? readyAccounts.filter(a => a.id !== reelAccount.id).map(account => {
        const ids = extraReelIds[account.id];
        const library = ids ? reelLibraryOrder(videos.filter(v => v.reelAccountId === account.id)) : [];
        const selected = new Set(ids);
        return {account, ids, library, picks: library.filter(v => selected.has(v.id))};
      }) : [];
  const extraGroups = otherProfiles.filter(item => item.ids);
  const currentSettings = JSON.stringify([
    workspace.id, extraReelIds, extraGroups.map(g => [g.account.id, g.picks.map(v=>v.id)]),
    reelAccount?.id,
    scheduleVideos.map((video) => video.id),
    reelMode,
    trialReels,
    singleTime,
    batchOrder,
    startDate,
    times,
    quantity,
    intervalMinutes,
    repeatVideos,
    caption,
    hashtags,
    firstComment,
    sourceFolder,
  ]);
  const previewOutdated = !queueSaved && previewSettings !== currentSettings;
  const reviewPageSize = 40;
  const reviewPages = Math.ceil(queue.length / reviewPageSize);

  const reelTextDefaults = { caption, hashtags, firstComment };
  const changeReelText = (post: QueueItem, field: keyof ReelText, value?: string) => {
    setReelTextDrafts((current) => {
      const next = new Map(current);
      const fields = { ...current.get(post.textKey) };
      if (value === undefined) delete fields[field];
      else fields[field] = value;
      if (Object.keys(fields).length) next.set(post.textKey, fields);
      else next.delete(post.textKey);
      return next;
    });
    setQueue((current) =>
      current.map((item) =>
        item.id === post.id ? { ...item, [field]: value ?? reelTextDefaults[field] } : item,
      ),
    );
  };

  const generatePreview = () => {
    if (!requirePlan()) return;
    setPreviewError("");
    if (!reelAccount) {
      setPreviewError("Escolha uma conta do Instagram.");
      return;
    }
    if (!scheduleVideos.length) {
      setPreviewError("Escolha pelo menos um vídeo vinculado a esta conta.");
      return;
    }
    if (
      !scheduleTimes.length ||
      (reelMode === "batch" && times.split(",").some((slot) => !slot.trim()))
    ) {
      setPreviewError("Preencha todos os horários ou remova os campos vazios.");
      return;
    }
    if (reelMode === "batch" && timeSlots.length !== times.split(",").length) {
      setPreviewError("Use horários diferentes para cada Reel.");
      return;
    }
    if (scheduleTimes.length > maxDailyReels) {
      setPreviewError(`Escolha até ${maxDailyReels} Reels por dia em cada conta.`);
      return;
    }
    if (!repeatVideos && reelsPerAccount > scheduleVideos.length) {
      setPreviewError("Escolha mais vídeos ou reduza o total por conta em Mais opções.");
      return;
    }
    if (!startDate) {
      setPreviewError("Escolha o primeiro dia da programação.");
      return;
    }
    try {
      const ordered = orderReelVideos(scheduleVideos, batchOrder, useFolderOrder);
      const next = buildReelSchedule(
        ordered,
        reelsPerAccount,
        startDate,
        scheduleTimes,
        workspace.timezone,
      );
      const minimumIntervalMs = Math.max(1, Number(intervalMinutes) || 1) * 60 * 1000;
      if (
        next.some(
          (post, index) =>
            index > 0 &&
            new Date(post.scheduledAt).getTime() - new Date(next[index - 1].scheduledAt).getTime() <
              minimumIntervalMs,
        )
      ) {
        setPreviewError("Separe os horários ou ajuste o intervalo em Mais opções.");
        return;
      }
      if (next.some((post) => new Date(post.scheduledAt).getTime() <= Date.now())) {
        setPreviewError(
          "Algum horário já passou. Escolha horários mais tarde ou comece em outro dia.",
        );
        return;
      }
      if (extraGroups.length !== Object.keys(extraReelIds).length) {
        setPreviewError("Uma conta foi desconectada. Volte à seleção de contas e confira o lote.");
        return;
      }
      if (extraGroups.reduce((sum,g) => sum + g.picks.length, next.length) > maxReelsPerBatch) {
        setPreviewError(`Selecione até ${maxReelsPerBatch} Reels no total.`);
        return;
      }
      const groups = [{account: reelAccount, slots: next}];
      for (const {account, ids, picks} of extraGroups) {
        if (!picks.length || picks.length !== ids?.length) {
          setPreviewError(`Confira os vídeos de @${account.username}. Selecione pelo menos um vídeo disponível.`);
          return;
        }
        const batch = picks[0].importBatch;
        const orderedExtras = orderReelVideos(picks, batchOrder, !!batch && picks.every(v=>v.importBatch === batch));
        const slots = buildReelSchedule(orderedExtras, picks.length, startDate, scheduleTimes, workspace.timezone);
        if (slots.some((slot,i)=>Date.parse(slot.scheduledAt)<=Date.now() ||
            (i>0 && Date.parse(slot.scheduledAt)-Date.parse(slots[i-1].scheduledAt)<minimumIntervalMs))) {
          setPreviewError(`Confira os horários e o intervalo de @${account.username}.`);
          return;
        }
        groups.push({account, slots});
      }
      setQueue(groups.flatMap(({account,slots}) =>
        reelTextSlots(slots, workspace.id, account.id, reelTextDrafts, reelTextDefaults).map(
          ({ video, ...slot }) => ({
            ...slot,
            id: crypto.randomUUID(),
            reelPublishMode: trialReels ? "trial" as const : "standard" as const,
            assetId: video.id,
            video: video.name,
            accountId: account.id,
            accountName: account.username,
          }),
        ),
      ));
      setQueueSaved(false);
      setReviewPage(0);
      setPreviewSettings(currentSettings);
      setNotice("");
      setReelStep("review");
      requestAnimationFrame(() => reviewHeading.current?.focus());
    } catch {
      setPreviewError("Confira se a data e os horários existem no fuso do espaço de trabalho.");
    }
  };

  const reviewSignature = JSON.stringify([currentSettings, queue, storiesChoice, sharedDirect, directFlow]);
  useEffect(() => {
    setReviewConfirmed(false);
    setScheduleFeedback("");
  }, [reviewSignature]);
  const scheduleErrors = reviewAutomation({
    accountId: selectedAccountId,
    connected: !!reelAccount,
    videoCount: queue.length,
    dailyCount: slotsPerDay,
    previewCurrent: !!queue.length && !previewOutdated,
    stories: storiesChoice,
    storyCount: storyReviewCount,
    confirmed: reviewConfirmed,
  });
  if (sharedCoverEnabled && !sharedCover)
    scheduleErrors.push("Escolha a capa que será usada em todos os Reels do lote.");

  const saveQueue = async () => {
    if (!requirePlan()) return;
    if (savingQueueLock.current || queueSaved || previewOutdated) return;
    if (scheduleErrors.length) {
      setScheduleFeedback(scheduleErrors.join(" "));
      return;
    }
    if (
      queue.some(
        (post) =>
          !connectedAccounts.some(
            (account) => account.id === post.accountId && account.connection_status === "connected",
          ),
      )
    ) {
      setScheduleFeedback("A conta selecionada não está conectada. Reconecte antes de salvar.");
      return;
    }
    if (
      queue.some(
        (post) =>
          !Number.isFinite(Date.parse(post.scheduledAt)) ||
          Date.parse(post.scheduledAt) <= Date.now(),
      )
    ) {
      setScheduleFeedback(
        "Há horários vencidos ou inválidos. Gere uma nova prévia antes de salvar.",
      );
      return;
    }
    if (!queue.length) {
      setScheduleFeedback(
        "Conecte e selecione uma conta profissional antes de salvar o agendamento.",
      );
      return;
    }
    if (queue.some((post) => captionWithHashtags(post.caption, post.hashtags).length > 2200)) {
      setScheduleFeedback(
        "A legenda combinada com as hashtags excede o limite de 2.200 caracteres do Instagram.",
      );
      return;
    }
    const flow = sharedDirect ? parseReelDirectFlow(directFlow) : null;
    if (flow?.error) {
      setScheduleFeedback(flow.error);
      return;
    }
    const directByPostId = new Map<string, { keyword: string; url: string }>();
    for (const post of queue) {
      if (flow?.payload) {
        directByPostId.set(post.id, flow.payload);
        continue;
      }
      if (!post.directKeyword?.trim() && !post.directUrl?.trim()) continue;
      const keyword = reelDirectKeyword(post.directKeyword ?? "");
      const url = reelDirectLink(post.directUrl ?? "");
      if (!keyword || !url) {
        setScheduleFeedback(`Confira a palavra-chave e o link HTTPS de ${post.video} em @${post.accountName}.`);
        return;
      }
      directByPostId.set(post.id, { keyword, url });
    }
    const withDirect = directByPostId.size > 0;
    savingQueueLock.current = true;
    setSavingQueue(true);
    setScheduleFeedback("");
    try {
      const mode = trialReels ? "trial" : "standard";
      if (queue.some((post) => post.reelPublishMode !== mode)) {
        setScheduleFeedback("O tipo de publicação mudou. Gere a prévia novamente.");
        return;
      }
      let coverIds: Map<string, string>;
      try {
        coverIds = await uploadReelCovers(
          postkit,
          workspace.id,
          queue,
          covers,
          uploadedCovers.current,
          sharedCoverEnabled ? sharedCover ?? undefined : undefined,
        );
      } catch {
        setScheduleFeedback("Não foi possível enviar a capa. Nenhum Reel foi agendado. Confira a imagem e tente novamente.");
        return;
      }
      const { error } = await postkit.rpc(sharedDirect || extraGroups.length ? "schedule_reviewed_account_batches" : trialReels ? "schedule_trial_instagram_reels" : withDirect ? "schedule_reviewed_reels_with_direct" : "schedule_reviewed_instagram_reels", {
        p_workspace_id: workspace.id,
        p_account_id: selectedAccountId,
        p_stories: storiesChoice,
        p_confirmed: reviewConfirmed,
        p_posts: queue.map((post) => ({
          idempotency_key: post.id,
          reel_publish_mode: post.reelPublishMode,
          workspace_id: workspace.id,
          instagram_account_id: post.accountId,
          media_asset_id: post.assetId,
          cover_asset_id: coverIds.get(post.assetId) ?? null,
          content_type: "reel",
          caption: captionWithHashtags(post.caption, post.hashtags),
          hashtags: reelHashtags(post.hashtags),
          scheduled_at: post.scheduledAt,
          timezone: workspace.timezone,
          status: "scheduled",
          first_comment: post.firstComment.trim() || null,
          ...(directByPostId.has(post.id) ? { direct: directByPostId.get(post.id)! } : {}),
        })),
      });
      if (error) {
        setScheduleFeedback(error.message.includes("direct_not_connected") ? "Autorize as mensagens do Direct em todas as contas selecionadas."
          : error.message.includes("stories_required") ? "Confira se cada conta tem Stories agendados ou escolha continuar sem Stories."
          : error.code === "PGRST202" && (sharedDirect || extraGroups.length) ? "O agendamento em lote ainda está indisponível. Nenhum Reel foi agendado."
          : trialReels && error.code === "PGRST202"
          ? "Reels de teste ainda indisponíveis. Nenhum vídeo foi agendado."
          : instagramScheduleError(error, "Reel"));
        return;
      }
      setQueueSaved(true);
      refreshPublicationQueue();
      setScheduleFeedback(
        workerStatus === "active"
          ? "Agendamento salvo. Acompanhe cada publicação no Histórico."
          : workerStatus === "inactive"
            ? "Agendamento salvo na fila. A publicação automática está desativada."
            : "Agendamento salvo na fila. O status da publicação automática ainda não foi confirmado.",
      );
    } catch (error) {
      setScheduleFeedback(instagramScheduleError(error, "Reel"));
    } finally {
      savingQueueLock.current = false;
      setSavingQueue(false);
    }
  };

  useEffect(() => {
    if (visiting || (tab !== "config" && tab !== "fila" && tab !== "stories")) return;
    let current = true;
    setWorkerStatus("checking");
    void getInstagramWorkerStatus({ data: { workspaceId: workspace.id } })
      .then(({ active }) => {
        if (current) setWorkerStatus(active ? "active" : "inactive");
      })
      .catch(() => {
        if (current) setWorkerStatus("unknown");
      });
    return () => {
      current = false;
    };
  }, [tab, workspace.id, visiting]);

  const activateWorker = async () => {
    if (!requirePlan()) return;
    if (activatingWorker || workerStatus === "active" || workerStatus === "checking") return;
    setActivatingWorker(true);
    setNotice("");
    try {
      const result = await enableInstagramWorker({ data: { workspaceId: workspace.id } });
      if (result.active) {
        setWorkerStatus("active");
        setNotice("Processamento automático ativado. Confira cada resultado no Histórico.");
      } else if (result.reason === "configuration") {
        setWorkerStatus("inactive");
        setNotice("O destino de publicação no Supabase precisa ser configurado ou reativado.");
      } else if (result.reason === "permission") {
        setNotice(
          "Somente o proprietário ou um administrador da operação pode ativar a publicação.",
        );
      } else {
        setWorkerStatus("unknown");
        setNotice("O servidor não conseguiu ativar a publicação automática. Tente novamente.");
      }
    } catch {
      setWorkerStatus("unknown");
      setNotice(
        "Não foi possível confirmar a ativação. Reabra Configurações para verificar o status.",
      );
    } finally {
      setActivatingWorker(false);
    }
  };

  const clearQueue = () => {
    setExtraReelIds({});
    setSharedDirect(false);
    setDirectFlow(createReelDirectFlow());
    setReelTextDrafts(new Map());
    resetCovers();
    setQueue([]);
    setQueueSaved(false);
    setNotice("Prévia limpa. Nenhuma publicação real foi afetada.");
  };
  const folderOptions = folders.filter(
    (folder) => folder.value !== looseReelsFolder || folder.count > 0,
  );

  return (
    <AppShell
      tutorialTab={appSetupOpen ? "setup" : tab}
      dashboard={tab === "dashboard" ? "instagram" : undefined}
      workspaceNavigation={(closeMenu) => (
        <nav
          aria-label="Seções da automação Instagram"
          className="workspace-sidebar-subnav automatic-subnav"
        >
          {tabGroups.map((group) => (
            <div key={group.label} className="automatic-subgroup">
              <p className="sr-only">
                {group.label}
              </p>
              {group.items.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setTab(id);
                    closeMenu();
                  }}
                  aria-current={tab === id ? "page" : undefined}
                  className={`tool-nav-link w-full text-left ${tab === id ? "is-active" : ""}`}
                >
                  <NavIcon name={id} icon={Icon} size="small" />
                  {label}
                </button>
              ))}
            </div>
          ))}
        </nav>
      )}
    >
      <div className="automatic-workspace">{workspaceControls}</div>
      <main className="mx-auto w-full min-w-0 max-w-[1600px] px-4 py-3 sm:px-6 sm:py-5">
        <header className="space-y-3">
          <NetworkNavigation active="instagram" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-3">
              {tab === "dashboard" && !appSetupOpen ? (
                <Link
                  to="/ferramentas"
                  aria-label="Voltar para Ferramentas"
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-border bg-card px-3 text-sm font-medium hover:bg-muted"
                >
                  <ArrowLeft size={16} aria-hidden /> Voltar
                </Link>
              ) : (
                <button
                  type="button"
                  aria-label="Voltar à visão geral do Automatic Post"
                  onClick={() => setTab("dashboard")}
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-border bg-card px-3 text-sm font-medium hover:bg-muted"
                >
                  <ArrowLeft size={16} aria-hidden /> Voltar
                </button>
              )}
              <h1 className="font-display text-lg font-semibold tracking-tight sm:text-2xl">
                {tabItems.find((item) => item.id === tab)?.label}
              </h1>
            </div>
            <button
              type="button"
              aria-controls="automatic-sections"
              aria-expanded={showSections}
              onClick={() => setShowSections(!showSections)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-3 text-sm font-medium hover:bg-muted"
            >
              <LayoutGrid size={16} aria-hidden /> Mais funções{" "}
              <ChevronDown size={15} aria-hidden className={showSections ? "rotate-180" : ""} />
            </button>
          </div>
          <nav aria-label="Atalhos do Automatic Post" className="grid grid-cols-3 gap-2 sm:gap-3">
            {shortcuts.map(({ id, icon: Icon, hint }) => {
              const label = tabItems.find((item) => item.id === id)?.label;
              return (
                <button
                  key={id}
                  type="button"
                  aria-label={label}
                  aria-current={tab === id ? "page" : undefined}
                  onClick={() => setTab(id)}
                  className="group flex min-w-0 flex-col items-center gap-2 rounded-2xl border border-border bg-card px-1 py-3 text-center shadow-sm transition-colors hover:border-red-500 focus-visible:outline-2 focus-visible:outline-red-500 aria-[current=page]:border-red-500 aria-[current=page]:bg-red-500/10 sm:flex-row sm:gap-3 sm:px-3 sm:text-left xl:p-4"
                >
                  <NavIcon name={id} icon={Icon} size="large" />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold leading-tight sm:text-sm xl:text-base">
                      {label}
                    </span>
                    <span className="mt-1 hidden text-xs leading-snug text-muted-foreground md:block">
                      {hint}
                    </span>
                  </span>
                  <ArrowRight
                    size={16}
                    aria-hidden
                    className="ml-auto hidden shrink-0 text-muted-foreground group-hover:text-brand-red xl:block"
                  />
                </button>
              );
            })}
          </nav>
          <nav
            id="automatic-sections"
            aria-label="Mais funções do Automatic Post"
            hidden={!showSections}
          >
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
              {tabGroups.map((group) =>
                group.items.map(({ id, label, icon: Icon }) =>
                  shortcuts.some((item) => item.id === id) ? null : (
                    <button
                      type="button"
                      key={id}
                      aria-current={tab === id ? "page" : undefined}
                      onClick={() => setTab(id)}
                      className="flex min-h-12 items-center gap-2 rounded-xl border border-border bg-card p-3 text-left text-sm font-medium hover:border-red-500 aria-[current=page]:border-red-500"
                    >
                      <NavIcon name={id} icon={Icon} /> {label}
                    </button>
                  ),
                ),
              )}
            </div>
          </nav>
        </header>

        {showLocalLogin && (
          <InstagramLocalLogin
            onReady={() => void connectInstagram(pendingLogin.mode, pendingLogin.analytics)}
            onClose={() => setShowLocalLogin(false)}
          />
        )}
        {notice && (
          <div className="mt-4 flex items-start justify-between gap-3 rounded-md border border-border bg-secondary/50 px-4 py-3 text-sm">
            <span role="status">{notice}</span>
            <button
              aria-label="Fechar aviso"
              onClick={() => setNotice("")}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
        )}

        {tab === "direct" && (
          <Panel title="Mousefy Direct">
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Configure palavras-chave, mensagens e regras do Direct neste ambiente. O Direct fica separado do Automatic Post e não aparece durante o agendamento.
              </p>
              <Link className="button-secondary" to="/automacao-instagram" search={{ tab: "fila" }}>
                Voltar para Automatic Post
              </Link>
            </div>
          </Panel>
        )}

        {tab === "alertas" && (
          <InstagramOperations
            workspaceId={workspace.id}
            timezone={workspace.timezone}
            visiting={!!visiting}
            {...operationActions}
          />
        )}

        {tab === "analytics" && (
          <InstagramAnalytics
            workspaceId={workspace.id}
            timezone={workspace.timezone}
            connecting={!!connecting}
            initialAccountId={analyticsAccountId}
            connectedAccounts={readyAccounts}
            onAuthorize={(mode) => void connectInstagram(mode, true)}
            onConnect={() => setTab("contas")}
          />
        )}

        {tab === "top-posts" && (
          <InstagramTopPosts
            connectedAccounts={readyAccounts}
            workspaceId={workspace.id}
            timezone={workspace.timezone}
            onAnalytics={() => setTab("analytics")}
          />
        )}

        {appSetupOpen && (
          <InstagramWorkspaceSetup
            app={app}
            workspaceId={workspace.id}
            initialGuideStep={0}
            onSaved={onAppSaved}
            onBack={() => setTab("dashboard")}
            onConnect={() => setTab("nova-conta", connectionTarget)}
            onChoosePlan={visiting ? requirePlan : undefined}
            connectedProfile={readyAccounts[0]?.username}
            connectionCheck={accountsLoadError ? "error" : accountsLoaded ? "ready" : "loading"}
            onVerifyConnection={() => {
              setAccountsLoadError("");
              if (!readyAccounts.length) setAccountsLoaded(false);
              setAccountRefresh((value) => value + 1);
            }}
          />
        )}

        {tab === "dashboard" && !appSetupOpen && (
          <section className="mt-4 space-y-4">
            <InstagramDashboard
              workspaceId={workspace.id}
              timezone={workspace.timezone}
              accounts={readyAccounts}
              videoCounts={videosLoaded ? videosByAccount : undefined}
              onOpenAccount={openAccount}
              refreshKey={historyRefresh + accountRefresh}
              appMode={app.mode}
              visiting={visiting}
              platformAppConfigured={app.platformAppConfigured}
              onAppSetup={() => setAppSetupOpen(true)}
              onAccountGuide={visiting ? () => setTab("nova-conta") : undefined}
              onAccounts={visiting ? requirePlan : () => setTab("nova-conta")}
              onLibrary={() => setTab("biblioteca")}
              onSchedule={() => setTab("fila")}
              onQueue={() => setTab("publicacoes")}
              onStories={() => setTab("stories")}
              onHistory={() => setTab("historico")}
              onAnalytics={() => setTab("analytics")}
              quickActions={
                <Panel title="O que você quer fazer?">
                  <div className="grid gap-3 sm:grid-cols-2">
                    {quickActions.map(({ tab: target, title, text, icon: Icon, tone }) => (
                      <button
                        key={target}
                        type="button"
                        className="group rounded-xl border border-border bg-background/40 p-4 text-left hover:border-primary/50 hover:bg-secondary/40"
                        onClick={() => setTab(target)}
                      >
                        <span className={`inline-flex rounded-lg p-2 ${tone}`}>
                          <Icon className="size-5" />
                        </span>
                        <span className="mt-3 flex items-center justify-between gap-2 text-sm font-semibold">
                          {title}
                          <ArrowRight className="size-4 shrink-0 text-muted-foreground group-hover:text-brand-red" />
                        </span>
                        <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                          {text}
                        </span>
                      </button>
                    ))}
                  </div>
                </Panel>
              }
            />
          </section>
        )}

        <div hidden={tab !== "perfis"}>
          <InstagramProfileDrafts
            workspaceId={workspace.id}
            accounts={readyAccounts}
            videos={videos}
            onConnect={() => setTab("contas")}
            onLibrary={openAccountLibrary}
            onReels={(accountId, daily, videoIds) => {
              if (linkingVideos || savingQueue) {
                setNotice("Aguarde a operação em andamento antes de abrir outro agendamento.");
                return;
              }
              if (queue.length && !queueSaved) {
                setNotice("Revise ou salve a prévia de Reels já aberta antes de carregar a ficha.");
                setTab("fila");
                return;
              }
              const owned = new Set(
                videos
                  .filter((video) => video.reelAccountId === accountId)
                  .map((video) => video.id),
              );
              const available = videoIds.filter((id) => owned.has(id));
              setReelTextDrafts(new Map());
              resetCovers();
              setQueue([]);
              setQueueSaved(false);
              setReelMode("batch");
              setExtraReelIds({});
              chooseReelAccount(accountId);
              setSourceFolder("");
              setSelectedVideoIds(videoIds.length ? available : null);
              setTimes(
                timeSlots.length >= daily
                  ? timeSlots.slice(0, daily).join(", ")
                  : dailyReelTimes(daily),
              );
              setQuantity(null);
              setRepeatVideos(false);
              setNotice(
                available.length < videoIds.length
                  ? "A ficha contém vídeos sem vínculo com esta conta. Confira a Biblioteca."
                  : "Conta e preferências da ficha carregadas. Gere uma prévia antes de agendar.",
              );
              setTab("fila");
            }}
            onStories={(accountId, productUrl) => {
              setStoryAccount({ id: accountId, request: crypto.randomUUID(), productUrl });
              setTab("stories");
            }}
          />
        </div>
        {!visiting && (tab === "fila" || tab === "publicacoes" || tab === "stories" || tab === "loops") && (
          <InstagramQueueCapacityPanel workspaceId={workspace.id} />
        )}

        <div hidden={tab !== "stories"}>
          {accountsLoadError ? (
            <div role="alert" className="mt-6 rounded-xl border border-border p-4 text-sm">
              {accountsLoadError}{" "}
              <button type="button" className="underline" onClick={() => {
                setAccountsLoadError("");
                setAccountRefresh((value) => value + 1);
              }}>Tentar novamente</button>
            </div>
          ) : !accountsLoaded ? (
            <p role="status" className="mt-6 text-sm">Carregando contas conectadas…</p>
          ) : (
          <InstagramStories
            active={tab === "stories"}
            workspaceId={workspace.id}
            timezone={workspace.timezone}
            accounts={readyAccounts}
            onConnect={() => setTab("nova-conta", "stories")}
            onSaved={refreshPublicationQueue}
            workerActive={workerStatus === "active"}
            profileAccount={storyAccount}
            batchNotice={
              storyNotice.tab === "stories" &&
              storyNotice.storyWorkspace === workspace.id &&
              storyNotice.storyAccount &&
              storyNotice.storyProgram
                ? {
                    accountId: storyNotice.storyAccount,
                    programId: storyNotice.storyProgram,
                    action: storyNotice.storyAction,
                  }
                : undefined
            }
          />
          )}
        </div>

        {(tab === "historico" || tab === "publicacoes") && (
          <InstagramHistory
            key={tab}
            mode={tab === "publicacoes" ? "queue" : "history"}
            accounts={readyAccounts}
            initialAccountId={tab === "publicacoes" ? queueAccountId : ""}
            onSchedule={(id) => (id ? startAccountReels(id) : setTab("fila"))}
            onCancelled={refreshPublicationQueue}
            workspaceId={workspace.id}
            timezone={workspace.timezone}
            refreshKey={historyRefresh + accountRefresh}
          />
        )}

        <div hidden={tab !== "loops"}>
          {tab === "loops" && (
            <InstagramLoops
              workspaceId={workspace.id}
              timezone={workspace.timezone}
              accounts={readyAccounts}
              videos={videos}
              onAccounts={() => setTab("contas")}
              onLibrary={() => setTab("biblioteca")}
              onSaved={refreshPublicationQueue}
            />
          )}
        </div>

        {(tab === "contas" || tab === "nova-conta") && (
          <section
            aria-label={tab === "nova-conta" ? "Passo a passo por conta" : undefined}
            className="mt-6 max-w-3xl"
          >
            {tab === "nova-conta" && !appSetupOpen && (
              <Panel
                title={
                  connectionTarget === "stories"
                    ? "Conectar conta para Stories"
                    : "Conectar Instagram"
                }
              >
                {(loginWaiting || connectionProgress) && (
                  <ol
                    aria-label="Etapas da conexão"
                    className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4"
                  >
                    {["Conectar", "Autorizar no Instagram", "Verificar", "Conectada"].map(
                      (label, index) => (
                        <li
                          key={label}
                          aria-current={index === activeConnectionStep ? "step" : undefined}
                          className={`rounded-lg border px-3 py-2 text-xs font-medium ${index <= activeConnectionStep ? "border-primary/40 bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}
                        >
                          {index + 1}. {label}
                        </li>
                      ),
                    )}
                  </ol>
                )}
                {connectionTarget === "stories" && !loginWaiting && !connectionProgress && (
                  <button
                    type="button"
                    onClick={() => setTab("stories")}
                    className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground"
                  >
                    <ArrowLeft className="size-4" aria-hidden /> Voltar para Stories
                  </button>
                )}
                {connectionProgress?.step === "success" ? (
                  <section className="space-y-4 rounded-xl border border-emerald-400/30 bg-emerald-400/5 p-4 sm:p-5">
                    <CheckCircle2 className="size-8 text-emerald-300" aria-hidden />
                    <div>
                      <h3
                        ref={connectionHeading}
                        tabIndex={-1}
                        className="font-display text-xl font-semibold"
                      >
                        Instagram conectado
                      </h3>
                      <p className="mt-1 text-sm text-muted-foreground">
                        O perfil{" "}
                        <strong className="text-foreground">@{connectionProgress.username}</strong>{" "}
                        está disponível nesta operação.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={continueConnectedAccount}
                        className="min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground"
                      >
                        {connectionTarget === "stories"
                          ? "Continuar para Stories"
                          : "Continuar para a biblioteca de Reels"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab("contas")}
                        className="min-h-11 rounded-lg border border-border px-4 text-sm font-semibold"
                      >
                        Ver contas
                      </button>
                    </div>
                  </section>
                ) : (
                  <>
                    {connectionProgress?.step === "error" && (
                      <div
                        role="alert"
                        className="mb-4 rounded-lg border border-amber-400/30 bg-amber-400/5 p-3 text-sm"
                      >
                        <h3 ref={connectionHeading} tabIndex={-1} className="font-semibold">
                          Conexão não concluída
                        </h3>
                        <p className="mt-1">{connectionProgress.message}</p>
                      </div>
                    )}
                    {visiting ? (
                      <div className="space-y-3">
                        <InstagramAccountTutorial expanded />
                        <button
                          type="button"
                          onClick={requirePlan}
                          className="min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground"
                        >
                          Conectar Instagram
                        </button>
                      </div>
                    ) : app.mode === "missing" ? (
                      <div className="space-y-3">
                        <div className="rounded-xl border border-border bg-card p-4 text-sm">
                          <p className="font-semibold">Falta cadastrar o app Meta desta operação</p>
                          <p className="mt-1 text-muted-foreground">
                            Conclua a configuração inicial em Primeiros passos para autorizar um
                            perfil.
                          </p>
                          <button
                            type="button"
                            onClick={() => setTab("dashboard")}
                            className="mt-3 min-h-11 rounded-lg border border-border px-4 font-semibold"
                          >
                            Ir para Primeiros passos
                          </button>
                        </div>
                        <InstagramAccountTutorial expanded />
                      </div>
                    ) : platformMetaUnavailable ? (
                      <p role="alert" className="text-sm text-amber-200">
                        {platformMetaMessage}
                      </p>
                    ) : (
                      !loginWaiting && (
                        <InstagramConnectWizard
                          key={workspace.id}
                          workspaceId={workspace.id}
                          appId={app.mode === "own" ? app.appId : undefined}
                        >
                          <button
                            type="button"
                            onClick={() => void connectInstagram("instagram_unified_login")}
                            disabled={
                              platformMetaUnavailable ||
                              !!connecting ||
                              loginWaiting ||
                              !accountsLoaded ||
                              !!accountsLoadError
                            }
                            className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-3 text-base font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                          >
                            <Instagram aria-hidden="true" className="size-4" />
                            {connecting === "instagram_unified_login"
                              ? "Abrindo autorização…"
                              : loginWaiting
                                ? "Aguardando seu Instagram…"
                                : !accountsLoaded && !accountsLoadError
                                  ? "Carregando suas contas…"
                                  : connectionStep === "error"
                                    ? "Tentar novamente"
                                    : "Conectar Instagram"}
                          </button>
                        </InstagramConnectWizard>
                      )
                    )}
                    {accountsLoadError && (
                      <p role="alert" className="mt-3 text-sm text-amber-200">
                        {accountsLoadError}{" "}
                        <button
                          type="button"
                          className="underline underline-offset-4"
                          onClick={() => {
                            setAccountsLoadError("");
                            setAccountRefresh((value) => value + 1);
                          }}
                        >
                          Tentar carregar novamente
                        </button>
                      </p>
                    )}
                    {loginWaiting && (
                      <div className="mb-4 rounded-lg border border-sky-400/30 bg-sky-400/5 p-4 text-sm">
                        <h3
                          ref={connectionHeading}
                          tabIndex={-1}
                          className="flex items-center gap-2 font-semibold"
                        >
                          <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />
                          {connectionStep === "verifying"
                            ? "Verificando a conexão"
                            : "Autorize no Instagram"}
                        </h3>
                        <p className="mt-2 text-muted-foreground">
                          {connectionStep === "verifying"
                            ? "Conferindo se a conta já aparece conectada nesta operação."
                            : "Conclua a autorização na aba do Instagram. Seu progresso continua nesta aba da Mousefy."}
                        </p>
                        {connectionStep !== "verifying" && (
                          <p className="mt-2 text-muted-foreground">
                            Se a Meta disser que o aplicativo está indisponível, confirme se o
                            perfil escolhido aceitou o convite. Volte aqui e clique em{" "}
                            <strong>Refazer configuração</strong> para revisar as etapas.
                          </p>
                        )}
                        <button
                          type="button"
                          className="mr-4 mt-2 font-medium underline underline-offset-4"
                          onClick={() => {
                            setConnectionProgress({ step: "verifying" });
                            setAccountRefresh((value) => value + 1);
                          }}
                        >
                          Já autorizei · verificar conexão
                        </button>
                        <button
                          type="button"
                          className="mt-2 font-medium underline underline-offset-4"
                          onClick={() => {
                            setLoginWaiting(false);
                            setConnectionProgress(null);
                            setNotice(
                              "Acompanhamento encerrado. Feche a aba do Instagram se ela continuar aberta. Você pode iniciar outra conexão.",
                            );
                          }}
                        >
                          Cancelar esta tentativa
                        </button>
                        <button
                          type="button"
                          className="ml-4 mt-2 font-medium underline underline-offset-4"
                          onClick={() => {
                            resetInstagramConnectWizard(workspace.id, 1);
                            setLoginWaiting(false);
                            setConnectionProgress(null);
                          }}
                        >
                          Refazer configuração
                        </button>
                      </div>
                    )}
                    <p className="mt-3 text-xs text-muted-foreground">
                      Para conectar outro perfil, use <strong>Trocar de conta</strong> na tela do
                      Instagram. Seus vídeos e agendamentos ficam separados por conta.
                    </p>
                    <details className="mt-4 rounded-md border border-border px-3 py-2 text-xs">
                      <summary className="cursor-pointer font-medium">Opções de navegador</summary>
                      <label className="mt-3 flex items-start gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={isolatedLogin}
                          disabled={loginWaiting || !!connecting}
                          onChange={(e) => setIsolatedLogin(e.target.checked)}
                        />
                        Usar uma sessão nova do Chrome (requer conector local)
                      </label>
                      <p className="mt-2 text-muted-foreground">
                        Use esta opção apenas se quiser uma janela independente. A conexão padrão
                        usa este navegador.
                      </p>
                    </details>
                  </>
                )}
              </Panel>
            )}
            {tab === "contas" && (
              <Panel title="Contas conectadas">
                {tab === "contas" && (
                  <button
                    ref={connectAccountButton}
                    type="button"
                    disabled={
                      !!connecting || loginWaiting || !accountsLoaded || !!accountsLoadError
                    }
                    className="mb-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                    onClick={() => {
                      if (!requirePlan()) return;
                      if (workspace) resetInstagramConnectWizard(workspace.id);
                      setConnectionTarget("reels");
                      setTab("nova-conta");
                    }}
                  >
                    Adicionar conta
                  </button>
                )}
                {accountsLoadError && (
                  <p role="alert" className="mb-4 text-sm text-muted-foreground">
                    {accountsLoadError}
                    {accountsLoaded && " A lista abaixo é a última atualização confirmada."}{" "}
                    <button
                      type="button"
                      className="underline"
                      onClick={() => setAccountRefresh((value) => value + 1)}
                    >
                      Tentar novamente
                    </button>
                  </p>
                )}
                {!accountsLoaded ? (
                  !accountsLoadError && (
                    <p role="status" className="text-sm text-muted-foreground">
                      Carregando contas…
                    </p>
                  )
                ) : readyAccounts.length ? (
                  <>
                    <p className="mb-4 text-sm text-muted-foreground">
                      Abra um perfil para sincronizar vídeos do Drive, agendar Reels ou acompanhar
                      os resultados dessa conta.
                    </p>
                    <InstagramAccountCards
                      accounts={readyAccounts}
                      selected={tab === "contas" ? openedAccountId : selectedAccountId}
                      videoCounts={videosLoaded ? videosByAccount : undefined}
                      disabled={libraryBusy || loginWaiting || !!connecting}
                      onSelect={tab === "contas" ? setOpenedAccountId : chooseReelAccount}
                      management={
                        tab === "contas"
                          ? {
                              workspaceId: workspace.id,
                              fallbackFocus: connectAccountButton,
                              onDisconnected: (account) => {
                                setConnectedAccounts((accounts) =>
                                  accounts.filter((item) => item.id !== account.id),
                                );
                                setAnalyticsAccountId((id) => id === account.id ? "" : id);
                                setQueueAccountId((id) => id === account.id ? "" : id);
                                setOpenedAccountId((id) => (id === account.id ? "" : id));
                                if (selectedAccountId === account.id) resetReelDraft("");
                                setAccountRefresh((value) => value + 1);
                                void queryClient.invalidateQueries({
                                  queryKey: ["mousehot-postkit-accounts", user?.id, workspace.id],
                                });
                                void queryClient.invalidateQueries({
                                  queryKey: ["mousehot-instagram-dashboard-accounts", user?.id, workspace.id],
                                });
                                setHistoryRefresh((value) => value + 1);
                                setNotice(`@${account.username} foi desconectada do Mousefy.`);
                              },
                            }
                          : undefined
                      }
                    />
                    {tab === "contas" && openedAccount && (
                      <section
                        aria-label={`Opções de @${openedAccount.username}`}
                        className="mt-5 space-y-4 rounded-xl border border-primary/30 bg-background/50 p-4 sm:p-5"
                      >
                        <InstagramConnectionDetails
                          key={openedAccount.id}
                          account={openedAccount}
                          workspaceId={workspace.id}
                          timeZone={workspace.timezone}
                          disabled={!!connecting || loginWaiting}
                          onChanged={() => setAccountRefresh((value) => value + 1)}
                          onReconnect={() => {
                            chooseReelAccount(openedAccount.id);
                            setTab("nova-conta");
                            void connectInstagram("instagram_unified_login");
                          }}
                        />
                        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                          <button
                            type="button"
                            disabled={libraryBusy}
                            className="rounded-lg border border-border px-3 py-3 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
                            onClick={() => openAccountLibrary(openedAccount.id)}
                          >
                            Biblioteca de Reels
                          </button>
                          {openedAccount.connection_status === "connected" && (
                            <>
                              <button
                                type="button"
                                disabled={libraryBusy}
                                className="rounded-lg bg-primary px-3 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                                onClick={() => startAccountReels(openedAccount.id)}
                              >
                                Agendar Reels
                              </button>
                              <button
                                type="button"
                                className="rounded-lg border border-border px-3 py-3 text-sm font-semibold hover:bg-secondary"
                                onClick={() => {
                                  setStoryAccount({
                                    id: openedAccount.id,
                                    request: crypto.randomUUID(),
                                    productUrl: null,
                                  });
                                  setTab("stories");
                                }}
                              >
                                Configurar Stories
                              </button>
                              <button
                                type="button"
                                className="rounded-lg border border-border px-3 py-3 text-sm font-semibold hover:bg-secondary"
                                onClick={() => {
                                  setTab("analytics");
                                  setAnalyticsAccountId(openedAccount.id);
                                }}
                              >
                                Ver resultados
                              </button>
                            </>
                          )}
                        </div>
                      </section>
                    )}
                  </>
                ) : (
                  <Empty
                    icon={Instagram}
                    title="Nenhuma conta conectada"
                    text="Depois da autorização, o nome de usuário da conta aparece aqui."
                  />
                )}
              </Panel>
            )}
          </section>
        )}

        {tab === "biblioteca" && (
          <section className="mt-6 space-y-4">
            {!libraryAccount ? (
              <Panel title="Bibliotecas das contas">
                <p className="mb-4 text-sm text-muted-foreground">
                  Abra a biblioteca da conta que vai receber os vídeos.
                </p>
                {connectedAccounts.length > 0 ? (
                  <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {connectedAccounts.map((account) => {
                      const count = videosByAccount.get(account.id) ?? 0;
                      return (
                        <li key={account.id} className="min-w-0">
                          <button
                            type="button"
                            disabled={libraryBusy}
                            onClick={() => openAccountLibrary(account.id)}
                            className="group flex h-full w-full items-center gap-3 rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition duration-200 hover:border-primary/50 hover:bg-primary/5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-primary motion-safe:hover:-translate-y-0.5 motion-reduce:transition-none disabled:opacity-50"
                          >
                            <span className="rounded-lg bg-fuchsia-400/10 p-2.5 text-fuchsia-300">
                              <Library className="size-5" aria-hidden />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block break-all text-sm font-semibold">
                                @{account.username}
                              </span>
                              <span className="block text-xs text-muted-foreground">
                                {videosLoaded
                                  ? count === 1
                                    ? "1 vídeo"
                                    : `${count} vídeos`
                                  : "Biblioteca de Reels"}
                              </span>
                            </span>
                            <ArrowRight className="size-4 shrink-0 text-brand-red" aria-hidden />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : accountsLoaded ? (
                  <button
                    type="button"
                    className="text-sm font-semibold text-brand-red"
                    onClick={visiting ? requirePlan : () => setTab("contas")}
                  >
                    Conectar conta do Instagram
                  </button>
                ) : (
                  <p className="text-sm text-muted-foreground">Carregando suas contas…</p>
                )}
              </Panel>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setLibraryOpen(false)}
                  className="inline-flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-semibold text-brand-red hover:bg-primary/10"
                >
                  <ArrowLeft className="size-4" aria-hidden /> Todas as bibliotecas
                </button>
                <header className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 py-4 sm:px-5">
                  <div className="min-w-0">
                    <h2 className="break-all font-display text-lg font-semibold">
                      Biblioteca de @{libraryAccount.username}
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {reelAccount
                        ? "Sincronize os vídeos do Google Drive e escolha quais vão para o próximo agendamento."
                        : "Reconecte a conta para sincronizar vídeos ou agendar Reels."}
                    </p>
                  </div>
                </header>
                {reelAccount && (
                  <InstagramDriveLibrary
                    key={reelAccount.id}
                    workspaceId={workspace.id}
                    accountId={reelAccount.id}
                    onLibraryChange={() => setVideoRefresh((value) => value + 1)}
                  />
                )}
                <InstagramLibraryShelf
                  key={libraryAccount.id}
                  folders={folders}
                  activeFolder={sourceFolder}
                  onFolder={selectFolder}
                  videos={libraryVideos}
                  loaded={videosLoaded}
                  selectedIds={selectedIds}
                  selectedCount={reelVideos.length}
                  onSelect={
                    reelAccount
                      ? (id, checked) => {
                          const selection = reelVideos.map((video) => video.id);
                          setSelectedVideoIds(
                            checked
                              ? [...selection, id]
                              : selection.filter((value) => value !== id),
                          );
                        }
                      : undefined
                  }
                  formatSize={formattedSize}
                  empty={
                    <p className="px-2 py-8 text-center text-sm text-muted-foreground">
                      {reelAccount
                        ? "Nenhum vídeo nesta pasta. Vincule ou sincronize o Google Drive acima."
                        : "Ainda não há vídeos nesta pasta."}
                    </p>
                  }
                >
                  {reelAccount && libraryVideos.length > 0 && (
                    <div className="sticky bottom-2 z-10 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3 shadow-lg lg:static lg:bg-secondary/30 lg:shadow-none">
                      <span className="text-sm text-muted-foreground">
                        Use a seleção desta pasta para montar o agendamento.
                      </span>
                      <button
                        type="button"
                        disabled={!reelVideos.length}
                        className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                        onClick={() => {
                          if (sourceFolder) setReelMode("batch");
                          setTab("fila");
                        }}
                      >
                        Próximo: configurar Reels <ArrowRight className="size-4" aria-hidden />
                      </button>
                    </div>
                  )}
                </InstagramLibraryShelf>
                {reelAccount && (
                  <>
                    {legacySources.size > 0 && (
                      <details className="mt-4 rounded-lg border border-amber-400/25 bg-amber-400/5 p-3">
                        <summary className="cursor-pointer text-sm font-semibold text-amber-200">
                          Vincular pastas e vídeos antigos
                        </summary>
                        <p className="mt-2 text-xs text-muted-foreground">
                          Arquivos antigos precisam de uma conta antes de entrar na programação.
                          Confira a pasta e o destino. O vínculo fica fixo após salvar.
                        </p>
                        <div className="mt-3 max-w-sm">
                          <Field label="Pasta ou vídeo sem conta">
                            <WorkspaceSelect
                              label="Pasta ou vídeo sem conta"
                              value={legacySourceId}
                              disabled={linkingVideos}
                              onValueChange={setLegacySourceId}
                              options={[
                                { value: "", label: "Escolher pasta ou vídeo" },
                                ...[...legacySources].map(([value, source]) => ({
                                  value,
                                  label:
                                    source.name + (source.batch ? ` (${source.count} vídeos)` : ""),
                                })),
                              ]}
                            />
                          </Field>
                        </div>
                        <button
                          type="button"
                          disabled={!legacySourceId || linkingVideos}
                          className="mt-2 rounded-md border border-amber-400/30 px-3 py-2 text-sm font-semibold text-amber-100 disabled:opacity-50"
                          onClick={() => void linkLegacyVideos()}
                        >
                          {linkingVideos ? "Vinculando…" : `Vincular a @${reelAccount.username}`}
                        </button>
                      </details>
                    )}
                  </>
                )}
              </>
            )}
          </section>
        )}

        {tab === "fila" && (
          <section className="mt-6 space-y-4">
            {!readyAccounts.length && !visiting && (
              <Panel title="Conecte uma conta para publicar Reels">
                <p className="mb-3 text-sm text-muted-foreground">
                  Escolha o perfil do Instagram que vai receber as publicações.
                </p>
                <button
                  type="button"
                  className="workspace-primary-action"
                  onClick={() => setTab("nova-conta")}
                >
                  Conectar Instagram
                </button>
              </Panel>
            )}
            <section aria-label="Etapas do agendamento de Reels" className="space-y-3">
              <ol className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                {reelSteps.map((step, index) => (
                  <li
                    key={step.id}
                    aria-current={reelStep === step.id ? "step" : undefined}
                    className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground aria-[current=step]:border-primary aria-[current=step]:bg-primary/10 aria-[current=step]:text-foreground sm:text-sm"
                  >
                    {index + 1}. {step.title}
                  </li>
                ))}
              </ol>
              {reelAccount && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3 text-sm">
                  <strong>Publicar em @{reelAccount.username}</strong>
                  <button
                    type="button"
                    disabled={savingQueue}
                    className="font-semibold text-brand-red hover:underline disabled:opacity-50"
                    onClick={() => openAccount(reelAccount.id)}
                  >
                    Voltar à conta
                  </button>
                  <button
                    type="button"
                    disabled={savingQueue || visiting}
                    className="rounded-md border border-destructive/40 px-3 py-2 text-sm font-semibold text-destructive disabled:opacity-50"
                    onClick={() => void cancelReelSchedule(reelAccount)}
                  >
                    Cancelar agendamento
                  </button>
                  {reelCancelFeedback && <p role="status" className="w-full text-sm text-muted-foreground">{reelCancelFeedback}</p>}
                </div>
              )}
            </section>
            <div hidden={reelStep === "review"}>
              <Panel
                title={reelSteps.find((step) => step.id === reelStep)?.title ?? "Agendar Reels"}
                headingRef={stepHeading}
              >
                <div hidden={reelStep !== "videos"}>
                  <div
                    role="group"
                    aria-label="Tipo de agendamento"
                    className="mb-4 grid gap-2 sm:grid-cols-2"
                  >
                    {(
                      [
                        { id: "single", title: "Um Reel", help: "Escolha um vídeo e um horário." },
                        {
                          id: "batch",
                          title: "Vários Reels",
                          help: "Monte uma programação com vários vídeos.",
                        },
                      ] as const
                    ).map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={reelMode === option.id}
                        onClick={() => { setExtraReelIds({}); setReelMode(option.id); }}
                        className="rounded-xl border border-border bg-card p-3 text-left hover:bg-secondary/40 aria-pressed:border-primary/60 aria-pressed:bg-primary/10"
                      >
                        <span className="block text-sm font-semibold">{option.title}</span>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {option.help}
                        </span>
                      </button>
                    ))}
                  </div>
                  <label className={`mb-4 flex cursor-pointer items-start gap-3 rounded-xl border p-4 ${trialReels ? "border-violet-500/60 bg-violet-500/10" : "border-border"}`}>
                    <input type="checkbox" className="mt-1 size-4 shrink-0 accent-violet-500"
                      checked={trialReels} disabled={savingQueue} onChange={(event) => setTrialReels(event.target.checked)} />
                    <span>
                      <strong className="block text-sm">{reelMode === "single" ? "Publicar como Reel de teste" : "Publicar o lote como Reels de teste"}</strong>
                      <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                        O Instagram mostra primeiro a quem ainda não segue a conta. Você decide no Instagram se quer compartilhar com todos.
                        Disponível para contas elegíveis.
                      </span>
                    </span>
                  </label>
                  {!accountReelFlow && (
                    <fieldset className="mb-5 rounded-xl border border-primary/30 bg-primary/5 p-4">
                      <legend className="px-1 text-sm font-semibold text-brand-red">
                        Em qual conta você vai publicar?
                      </legend>
                      {!!readyAccounts.length && (
                        <div className="max-w-sm">
                          <ReelAccountSelect
                            accounts={readyAccounts}
                            value={reelAccount?.id ?? ""}
                            onChange={chooseReelAccount}
                            disabled={linkingVideos || savingQueue}
                          />
                        </div>
                      )}
                      {!readyAccounts.length && (
                        <button
                          type="button"
                          className="py-1 text-sm font-semibold text-brand-red underline"
                          onClick={visiting ? requirePlan : () => setTab("contas")}
                        >
                          Conectar minha primeira conta
                        </button>
                      )}
                    </fieldset>
                  )}
                  <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
                    <div>
                      <h3 className="text-sm font-semibold text-brand-red">
                        {reelMode === "single" ? "Qual vídeo?" : "Quais vídeos?"}
                      </h3>
                      {reelMode === "single" && libraryVideos.length > 0 ? (
                        <WorkspaceSelect
                          label="Escolha o vídeo do Reel"
                          className="mt-2"
                          value={singleVideoId}
                          options={[
                            { value: "", label: "Selecione na biblioteca" },
                            ...libraryVideos.map((video) => ({
                              value: video.id,
                              label: video.name,
                            })),
                          ]}
                          onValueChange={setSingleVideoId}
                        />
                      ) : (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {scheduleVideos.length === 1
                            ? "1 vídeo escolhido"
                            : scheduleVideos.length
                              ? `${scheduleVideos.length} vídeos escolhidos`
                              : "Abra a Biblioteca para escolher os vídeos desta conta."}
                        </p>
                      )}
                      {folderOptions.length > 1 && (
                        <div className="mt-2">
                          <Field label="Pasta desta conta">
                            <WorkspaceSelect
                              label="Pasta desta conta"
                              value={sourceFolder}
                              options={folderOptions}
                              onValueChange={selectFolder}
                            />
                          </Field>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="rounded-md border border-border px-3 py-2 text-sm font-semibold hover:bg-secondary"
                      disabled={libraryBusy}
                      onClick={() =>
                        reelAccount ? openAccountLibrary(reelAccount.id) : setTab("biblioteca")
                      }
                    >
                      {reelMode === "single"
                        ? "Abrir biblioteca"
                        : accountVideos.length
                          ? "Escolher vídeos na Biblioteca"
                          : "Adicionar vídeos na Biblioteca"}
                    </button>
                  </div>
                  {otherProfiles.length > 0 && (
                    <fieldset className="mt-4 space-y-3 rounded-xl border border-border p-4">
                      <legend className="px-1 text-sm font-semibold">Adicionar outras contas do Instagram</legend>
                      <p className="text-sm text-muted-foreground">Escolha os vídeos da Biblioteca de cada perfil. As contas extras seguem os mesmos horários, com uma publicação por vídeo selecionado.</p>
                      {otherProfiles.map(({account, library, ids, picks}) => (
                        <div key={account.id} className="space-y-2">
                          <label className="flex items-center gap-2 text-sm font-semibold">
                            <input type="checkbox" checked={!!ids} disabled={libraryBusy}
                              onChange={() => setExtraReelIds(current => {
                                const next = {...current};
                                if (next[account.id]) delete next[account.id];
                                else next[account.id] = [];
                                return next;
                              })} />
                            @{account.username} · {videosByAccount.get(account.id) ?? 0} vídeos
                          </label>
                          {ids && (library.length ? <div className="rounded-lg bg-secondary/40 p-3 text-sm">
                            <button type="button" className="mb-2 font-semibold underline" onClick={()=>setExtraReelIds(current=>({...current,
                              [account.id]: picks.length===library.length ? [] : library.map(v=>v.id)}))}>
                              {picks.length===library.length ? "Limpar seleção" : "Selecionar todos"}
                            </button> · {picks.length} de {library.length}
                            <div className="max-h-48 overflow-y-auto">{library.map(video=>
                              <label key={video.id} className="flex items-center gap-2 py-1.5">
                                <input type="checkbox" checked={ids.includes(video.id)} onChange={() =>
                                  setExtraReelIds(current=>({...current,[account.id]:ids.includes(video.id)
                                    ? ids.filter(id=>id!==video.id) : [...ids,video.id]}))}/>
                                <span className="break-all">{video.name}</span>
                              </label>)}</div>
                          </div> : <p className="text-sm">Adicione vídeos à Biblioteca desse perfil antes de incluí-lo no lote.</p>)}
                        </div>
                      ))}
                    </fieldset>
                  )}
                </div>
                <section
                  hidden={reelStep !== "content"}
                  className="mb-5 space-y-3 rounded-xl border border-fuchsia-400/25 bg-fuchsia-400/5 p-3 sm:p-4"
                >
                  <div>
                    <h3 className="text-sm font-semibold text-fuchsia-200">
                      Legenda e capa
                    </h3>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Defina a legenda, as hashtags e o primeiro comentário para o lote. Na prévia, você pode ajustar cada campo por Reel.
                    </p>
                  </div>
                  <ReelCaptionFields
                    caption={caption}
                    hashtags={hashtags}
                    onCaptionChange={setCaption}
                    onHashtagsChange={setHashtags}
                  />
                  {coverVideo && (
                    <div className="min-w-0 space-y-2">
                      {reelMode === "batch" && (
                        <label className="flex items-center gap-2 text-sm font-medium">
                          <input
                            type="checkbox"
                            checked={useSharedCover}
                            disabled={savingQueue || queueSaved}
                            onChange={(event) => {
                              setUseSharedCover(event.target.checked);
                              setReviewConfirmed(false);
                            }}
                          />
                          Usar a mesma capa em todos os Reels
                        </label>
                      )}
                      {!sharedCoverEnabled && scheduleVideos.length > 1 && (
                        <label className="block text-sm">
                          Escolha o vídeo para definir a capa
                          <select className="field mt-1 w-full max-w-full" disabled={savingQueue || queueSaved}
                            value={coverVideo.id} onChange={(event) => setCoverVideoId(event.target.value)}>
                            {scheduleVideos.map((item) => (
                              <option key={item.id} value={item.id}>{covers.has(item.id) ? "✓ " : ""}{item.name}</option>
                            ))}
                          </select>
                        </label>
                      )}
                      {sharedCoverEnabled ? (
                        <ReelCoverField key="shared-cover" file={sharedCover}
                          onChange={changeSharedCover} disabled={savingQueue || queueSaved} />
                      ) : (
                        <ReelCoverField key={coverVideo.id} file={covers.get(coverVideo.id) ?? null}
                          onChange={(file) => changeCover(coverVideo.id, file)} disabled={savingQueue || queueSaved} />
                      )}
                    </div>
                  )}
                  <details className="rounded-lg border border-fuchsia-400/20 p-3">
                    <summary className="cursor-pointer text-sm font-semibold">
                      Primeiro comentário do lote (opcional)
                    </summary>
                    <div className="mt-3 grid gap-3 lg:grid-cols-2">
                      <div className="rounded-xl border border-border bg-card p-3">
                        <Field label="Primeiro comentário (opcional)">
                          <textarea
                            className="field min-h-20"
                            value={firstComment}
                            maxLength={2200}
                            placeholder="Texto ou hashtags para o primeiro comentário"
                            onChange={(event) => setFirstComment(event.target.value)}
                          />
                        </Field>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Sai após a confirmação do Reel. A conta precisa autorizar comentários na
                          Meta.
                        </p>
                      </div>
                    </div>
                  </details>
                </section>
                <section
                  hidden={reelStep !== "timing"}
                  className="space-y-4 rounded-xl border border-sky-400/25 bg-card p-3 sm:p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-sky-200">Dias e horários</h3>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {reelMode === "batch"
                          ? "Os horários se repetem até acabarem os vídeos."
                          : "Escolha a data e o horário em que o Reel deve sair."}
                      </p>
                    </div>
                    <span className="rounded-full border border-sky-400/25 px-2.5 py-1 text-xs text-sky-200">
                      {timezoneLabel}
                    </span>
                  </div>
                  <div className={reelMode === "single" ? "grid gap-3 lg:grid-cols-2" : undefined}>
                    <ScheduleDate
                      value={startDate}
                      timezone={workspace.timezone}
                      onChange={setStartDate}
                    />
                    {reelMode === "single" ? (
                      <div className="flex items-center gap-3 rounded-xl border border-sky-400/20 bg-sky-400/5 p-3">
                        <span className="shrink-0 rounded-lg bg-sky-400/15 px-2.5 py-1.5 text-sm font-semibold text-sky-200">
                          Reel 1
                        </span>
                        <Field label="Horário de publicação">
                          <input
                            type="time"
                            aria-label="Horário de publicação do Reel 1"
                            className="field text-base"
                            value={singleTime}
                            onChange={(event) => setSingleTime(event.target.value)}
                          />
                        </Field>
                      </div>
                    ) : null}
                  </div>
                  {pastTimeToday && (
                    <p className="rounded-lg bg-amber-400/10 p-3 text-sm text-amber-200">
                      O horário de {pastTimeToday} de hoje já passou. Escolha Amanhã ou edite o
                      horário.
                    </p>
                  )}
                  {reelMode === "batch" && (
                    <ReelTimingFields
                      value={times}
                      slots={timeSlots}
                      onChange={setTimes}
                      intervalMinutes={intervalMinutes}
                      onIntervalChange={setIntervalMinutes}
                    >
                      <div className="grid items-start gap-3 lg:grid-cols-2">
                        <Field label="Total de Reels por conta (opcional)">
                          <input
                            type="number"
                            min={1}
                            max={maxReelsPerBatch}
                            value={quantity ?? ""}
                            placeholder="Usar os vídeos selecionados"
                            onChange={(event) =>
                              setQuantity(
                                event.target.value === "" ? null : Number(event.target.value),
                              )
                            }
                            className="field"
                          />
                        </Field>
                        <div className="space-y-2">
                          <div
                            role="group"
                            aria-label="Escolher ordem dos Reels"
                            className="flex flex-wrap gap-2"
                          >
                            {(
                              [
                                ["selection", "Na ordem da biblioteca"],
                                ["numeric", "Ordem numérica"],
                                ["random", "Ordem aleatória"],
                              ] as const
                            ).map(([value, label]) => (
                              <button
                                type="button"
                                key={value}
                                aria-pressed={batchOrder === value}
                                className="filter-chip"
                                onClick={() => setBatchOrder(value)}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <label className="flex items-start gap-2 rounded-lg border border-border p-3 text-sm">
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={repeatVideos}
                            onChange={(event) => setRepeatVideos(event.target.checked)}
                          />
                          Repetir vídeos se a seleção for menor que o total do lote.
                        </label>
                      </div>
                    </ReelTimingFields>
                  )}
                </section>
                <div
                  hidden={reelStep !== "timing"}
                  className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-500/30 bg-amber-500/5 p-4"
                >
                  <div>
                    <p className="text-sm font-semibold">Confira a programação</p>
                    <p className="text-xs text-muted-foreground">
                      {reelAccount && scheduleVideos.length && slotsPerDay
                        ? `@${reelAccount.username} · ${reelsPerAccount} ${reelsPerAccount === 1 ? "Reel" : "Reels"} · ${daysInBatch} ${daysInBatch === 1 ? "dia" : "dias"} de programação.`
                        : "Escolha a conta, os vídeos e os horários para ver a prévia."}
                    </p>
                  </div>
                  <button
                    onClick={generatePreview}
                    disabled={savingQueue}
                    className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
                  >
                    <Sparkles className="size-3" /> Próximo: revisar Reels
                  </button>
                  {previewError && (
                    <p role="alert" className="basis-full text-sm text-amber-300">
                      {previewError}
                    </p>
                  )}
                </div>
                {reelStep !== "timing" && (
                  <div className="mt-5 flex flex-wrap justify-end gap-3 border-t border-border pt-4">
                    {reelStep === "content" && (
                      <button
                        type="button"
                        onClick={() => showReelStep("videos")}
                        className="rounded-lg border border-border px-4 py-2 font-semibold hover:bg-secondary"
                      >
                        Voltar
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={
                        reelStep === "videos" &&
                        (!reelAccount || !scheduleVideos.length || libraryBusy)
                      }
                      onClick={() => showReelStep(reelStep === "videos" ? "content" : "timing")}
                      className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50"
                    >
                      {reelStep === "videos"
                        ? "Próximo: legenda e capa"
                        : "Próximo: dias e horários"}
                      <ArrowRight className="size-4" aria-hidden />
                    </button>
                  </div>
                )}
                {reelStep === "timing" && (
                  <button
                    type="button"
                    onClick={() => showReelStep("content")}
                    className="mt-4 rounded-lg border border-border px-4 py-2 font-semibold hover:bg-secondary"
                  >
                    Voltar à legenda e capa
                  </button>
                )}
              </Panel>
            </div>
            {reelStep === "review" && (
              <Panel
                title={queueSaved ? "Reels agendados" : "Prévia da programação"}
                headingRef={reviewHeading}
                action={
                  queue.length > 0 && !queueSaved ? (
                    <button
                      onClick={clearQueue}
                      disabled={savingQueue}
                      className="text-xs font-semibold text-muted-foreground hover:text-foreground"
                    >
                      Limpar prévia
                    </button>
                  ) : undefined
                }
              >
                {queue.length ? (
                  <>
                    <p className="text-xs text-muted-foreground">
                      {queue[0].reelPublishMode === "trial" && (
                        <strong className="mb-2 block text-sm text-violet-500">Modo de teste · Liberação para todos somente pelo Instagram</strong>
                      )}
                      {queue.length === 1 ? "1 publicação" : `${queue.length} publicações`} ·
                      Confira os vídeos, contas e horários abaixo.
                    </p>
                    {previewOutdated && (
                      <p
                        role="status"
                        className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200"
                      >
                        Você mudou a programação. Clique em “Ver prévia dos Reels” para revisar os
                        novos dados.
                      </p>
                    )}
                    {!queueSaved && !previewOutdated && (
                      <section className="mt-4 rounded-lg border border-border p-3">
                        <label className="flex items-center gap-2 text-sm font-medium">
                          <input
                            type="checkbox"
                            checked={sharedDirect}
                            disabled={savingQueue}
                            onChange={(event) => setSharedDirect(event.target.checked)}
                          />
                          Usar o mesmo fluxo em todos os Reels
                        </label>
                        {sharedDirect && (
                          <>
                            <p className="mt-2 text-xs text-muted-foreground">
                              Cada Reel terá uma regra própria na conta exibida na prévia.
                              A entrega fica disponível após a publicação e a confirmação de seguidor.
                            </p>
                            <ReelDirectFlowFields
                              flow={directFlow}
                              onChange={setDirectFlow}
                              disabled={savingQueue}
                            />
                          </>
                        )}
                      </section>
                    )}
                    {!sharedDirect && !queueSaved && !previewOutdated && (
                      <form className="mt-4 rounded-lg border border-border p-3" onSubmit={(event) => {
                        event.preventDefault();
                        const lines = String(new FormData(event.currentTarget).get("directBatch")).split(/\r?\n/).filter((line) => line.trim());
                        const materials = new Map<string, { directKeyword: string; directUrl: string }>();
                        for (const line of lines) {
                          const [name, keyword, raw, extra] = line.split(/[;\t]/).map((value) => value.trim());
                          const url = reelDirectLink(raw ?? "");
                          if (!name || !reelDirectKeyword(keyword ?? "") || !url || extra!==undefined || materials.has(name) || !queue.some((post)=>post.video===name)) {
                            setScheduleFeedback("Revise a linha do arquivo " + (name || "sem nome") + ". Use o nome exato da prévia, uma palavra e um link HTTPS.");
                            return;
                          }
                          materials.set(name,{directKeyword:keyword,directUrl:url});
                        }
                        if (!materials.size) return;
                        if ([...materials].some(([name]) => new Set(queue.filter((post) => post.video===name).map((post)=>post.assetId)).size>1)) {
                          setScheduleFeedback("Há arquivos diferentes com o mesmo nome. Renomeie-os ou preencha o material por Reel.");
                          return;
                        }
                        setQueue((current)=>current.map((post)=>({...post,...materials.get(post.video)})));
                      }}>
                        <label className="block text-sm font-medium">
                          Materiais em lote
                          <textarea name="directBatch" rows={3} className="field mt-1 w-full" disabled={savingQueue}
                            placeholder="Reel 1.mp4;MUSE;https://exemplo.com/muse.pdf" />
                        </label>
                        <p className="my-2 text-xs text-muted-foreground">Cole uma linha por arquivo com nome, palavra-chave e link separados por ponto e vírgula ou tabulação.</p>
                        <button type="submit" disabled={savingQueue} className="rounded border border-border px-3 py-1 text-sm font-semibold">Vincular materiais à prévia</button>
                      </form>
                    )}
                    {sharedCoverEnabled && !queueSaved && !previewOutdated && (
                      <div className="mt-4 space-y-2">
                        <p className="text-sm font-semibold">Capa de todos os Reels da prévia</p>
                        {!sharedCover && (
                          <p className="text-xs text-muted-foreground">Escolha uma capa para agendar o lote.</p>
                        )}
                        <ReelCoverField file={sharedCover} onChange={changeSharedCover} disabled={savingQueue} />
                      </div>
                    )}
                    <div className="mt-4 max-h-[560px] overflow-auto">
                      {queue
                        .slice(reviewPage * reviewPageSize, (reviewPage + 1) * reviewPageSize)
                        .map((post, index) => (
                          <div
                            key={post.id}
                            className="flex items-center gap-3 border-b border-border py-3 last:border-0"
                          >
                            <span className="w-10 text-xs font-semibold text-muted-foreground">
                              #{reviewPage * reviewPageSize + index + 1}
                            </span>
                            <Video className="size-4 shrink-0 text-brand-red" />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium">
                                {post.video} · @{post.accountName}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {post.date} · {post.time} ({workspace.timezone})
                              </p>
                              {!queueSaved && !previewOutdated ? (
                                <div className="mt-2 text-xs">
                                  {!sharedCoverEnabled && (
                                    <ReelCoverField file={covers.get(post.assetId) ?? null}
                                      onChange={(file) => changeCover(post.assetId, file)} disabled={savingQueue} />
                                  )}
                                  {([
                                    ["caption", "Legenda", "Escreva a legenda deste Reel"],
                                    ["hashtags", "Hashtags", "Ex.: #moda, #lookdodia"],
                                    ["firstComment", "Primeiro comentário", "Texto ou hashtags do comentário"],
                                  ] as const).map(([field, label, placeholder]) => (
                                    <div key={field} className="mt-2">
                                      <label className="block font-medium">
                                        {label} deste Reel
                                        <textarea
                                          className="field mt-1 w-full font-normal"
                                          rows={field === "caption" ? 3 : 2}
                                          aria-label={`${label} de ${post.video}, @${post.accountName}, em ${post.date} às ${post.time}`}
                                          placeholder={placeholder}
                                          value={post[field]}
                                          maxLength={2200}
                                          disabled={savingQueue}
                                          onChange={(event) => changeReelText(post, field, event.target.value)}
                                        />
                                      </label>
                                      <div className="mt-1 flex flex-wrap justify-between gap-2 text-muted-foreground">
                                        <span>
                                          {reelTextDrafts.get(post.textKey)?.[field] === undefined
                                            ? "Usa o padrão do lote"
                                            : "Ajuste individual"}
                                        </span>
                                        {reelTextDrafts.get(post.textKey)?.[field] !== undefined && (
                                          <button
                                            type="button"
                                            disabled={savingQueue}
                                            className="font-semibold text-brand-red"
                                            onClick={() => changeReelText(post, field)}
                                          >
                                            Usar padrão do lote
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                  <div className="mt-2 text-muted-foreground">
                                    {captionWithHashtags(post.caption, post.hashtags).length}/2200 caracteres na legenda com hashtags
                                    {captionWithHashtags(post.caption, post.hashtags).length > 2200 && (
                                      <p className="text-amber-200">Reduza a legenda ou as hashtags deste Reel.</p>
                                    )}
                                  </div>
                                </div>
                              ) : (
                                <div className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">
                                  <p>{captionWithHashtags(post.caption, post.hashtags) || "Sem legenda ou hashtags"}</p>
                                  {post.firstComment.trim() && (
                                    <p className="mt-1">Primeiro comentário: {post.firstComment.trim()}</p>
                                  )}
                                </div>
                              )}
                              {queueSaved && sharedDirect && (
                                <p className="mt-1 break-all text-xs text-muted-foreground">
                                  Direct · {directFlow.keyword.trim()} · {directFlow.buttons[0]?.url.trim()}
                                </p>
                              )}
                              {queueSaved && !sharedDirect && post.directKeyword?.trim() && (
                                <p className="mt-1 break-all text-xs text-muted-foreground">
                                  Direct · {post.directKeyword.trim()} · {post.directUrl}
                                </p>
                              )}
                              {!sharedDirect && !queueSaved && !previewOutdated && (
                                <details className="mt-2 text-xs" >
                                  <summary className="cursor-pointer font-semibold text-brand-red">
                                    Material no Direct
                                  </summary>
                                  <p className="mt-1 text-muted-foreground">
                                    A entrega fica aguardando a publicação deste Reel e a confirmação de seguidor.
                                  </p>
                                  <label className="mt-2 block">
                                    Palavra do comentário
                                    <input className="field mt-1" placeholder="Ex. MUSE" maxLength={80}
                                      value={post.directKeyword ?? ""} disabled={savingQueue}
                                      onChange={(event) => {
                                        const value=event.target.value;
                                        setQueue((current) => current.map((item) =>
                                          item.id === post.id ? { ...item, directKeyword: value } : item));
                                      }}
                                    />
                                  </label>
                                  <label className="mt-2 block">
                                    Link do material deste Reel
                                    <input className="field mt-1" type="url" placeholder="https://…" maxLength={870}
                                      value={post.directUrl ?? ""} disabled={savingQueue}
                                      onChange={(event) => {
                                        const value=event.target.value;
                                        setQueue((current) => current.map((item) =>
                                          item.id === post.id ? { ...item, directUrl: value } : item));
                                      }}
                                    />
                                  </label>
                                </details>
                              )}
                            </div>
                            <span className="rounded-full bg-secondary px-2 py-1 text-[10px] font-semibold">
                              {queueSaved ? "Agendado" : "Prévia"}
                            </span>
                          </div>
                        ))}
                    </div>
                    {reviewPages > 1 && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                        <button
                          type="button"
                          className="rounded border border-border px-3 py-1.5 disabled:opacity-50"
                          disabled={reviewPage === 0}
                          onClick={() => setReviewPage((page) => page - 1)}
                        >
                          Anterior
                        </button>
                        <span aria-live="polite">
                          Página {reviewPage + 1} de {reviewPages}
                        </span>
                        <button
                          type="button"
                          className="rounded border border-border px-3 py-1.5 disabled:opacity-50"
                          disabled={reviewPage + 1 >= reviewPages}
                          onClick={() => setReviewPage((page) => page + 1)}
                        >
                          Próxima
                        </button>
                      </div>
                    )}
                    <InstagramAutomationReview
                      username={reelAccount?.username ?? ""}
                      confirmed={reviewConfirmed}
                      onConfirm={setReviewConfirmed}
                      disabled={savingQueue || queueSaved}
                    />
                    {workerStatus !== "active" && (
                      <div className="mt-3 rounded-lg border border-amber-500/30 p-3 text-sm">
                        <p>
                          {workerStatus === "inactive"
                            ? "A publicação automática está desativada. Você pode salvar o agendamento na fila."
                            : workerStatus === "checking"
                              ? "Verificando o status da publicação automática."
                              : "O status da publicação automática está indisponível. Você pode salvar o agendamento na fila."}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Revise os horários vencidos na fila antes de reativar a publicação.
                        </p>
                        <button
                          type="button"
                          className="mt-2 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50"
                          disabled={activatingWorker || workerStatus === "checking"}
                          onClick={() => void activateWorker()}
                        >
                          {activatingWorker ? "Ativando…" : "Ativar publicação automática"}
                        </button>
                      </div>
                    )}
                    {scheduleFeedback && (
                      <p
                        className="rounded-md border border-border p-3 text-sm"
                        role={queueSaved ? "status" : "alert"}
                      >
                        {scheduleFeedback}
                      </p>
                    )}
                    {!queueSaved && scheduleErrors.length > 0 && (
                      <ul className="mt-3 space-y-1 text-xs text-amber-200">
                        {scheduleErrors.map((error) => (
                          <li key={error}>{error}</li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-secondary/30 p-4">
                      <p className="max-w-xl text-xs leading-5 text-muted-foreground">
                        Confira contas, vídeos e horários. Salvar autoriza a programação deste lote;
                        o Histórico mostra o resultado individual de cada publicação.
                      </p>
                      {queueSaved ? (
                        <button
                          type="button"
                          onClick={() => {
                            setTab("publicacoes");
                            setQueueAccountId(selectedAccountId);
                          }}
                          className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
                        >
                          Próximo: acompanhar na fila
                        </button>
                      ) : (
                        <button
                          onClick={() => void saveQueue()}
                          disabled={
                            savingQueue ||
                            scheduleErrors.length > 0 ||
                            queueSaved ||
                            previewOutdated ||
                            queue.some(
                              (post) =>
                                !connectedAccounts.some(
                                  (account) =>
                                    account.id === post.accountId &&
                                    account.connection_status === "connected",
                                ),
                            )
                          }
                          className="rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
                        >
                          {savingQueue ? "Salvando…" : "Salvar agendamento"}
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <Empty
                    icon={CalendarDays}
                    title="Nenhuma prévia gerada"
                    text="Selecione vídeos e gere uma programação para revisar a distribuição de datas e horários."
                  />
                )}
                {!queueSaved && (
                  <button
                    type="button"
                    disabled={savingQueue}
                    onClick={() => showReelStep("timing")}
                    className="mt-4 rounded-lg border border-border px-4 py-2 font-semibold hover:bg-secondary disabled:opacity-50"
                  >
                    Voltar aos horários
                  </button>
                )}
              </Panel>
            )}
          </section>
        )}

        {tab === "conteudo" && (
          <section className="mt-6">
            <Panel title="Legendas e hashtags">
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Prepare o texto opcional do próximo agendamento. Você pode editar estes mesmos
                  campos na tela Agendar Reels.
                </p>
                <ReelCaptionFields
                  caption={caption}
                  hashtags={hashtags}
                  onCaptionChange={setCaption}
                  onHashtagsChange={setHashtags}
                />
                <button
                  type="button"
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
                  onClick={() => setTab("fila")}
                >
                  Ir para Agendar Reels <ArrowRight className="size-4" />
                </button>
              </div>
            </Panel>
          </section>
        )}

        {tab === "config" && (
          <section className="mt-6 space-y-4">
            <Panel title="Horários para agendar Reels">
              <div className="space-y-4">
                <p className="max-w-xl text-sm text-muted-foreground">
                  Ajuste os horários do próximo lote aqui ou na tela Agendar Reels. As escolhas
                  ficam disponíveis enquanto o painel estiver aberto.
                </p>
                <div className="flex items-center gap-3 rounded-xl border border-emerald-400/25 bg-emerald-400/5 p-3">
                  <Clock3 className="size-5 shrink-0 text-emerald-300" aria-hidden />
                  <div>
                    <p className="text-xs text-muted-foreground">Fuso horário da operação</p>
                    <p className="break-all text-sm font-semibold text-emerald-200">
                      {timezoneLabel}
                    </p>
                  </div>
                </div>
                <ReelTimingFields
                  value={times}
                  slots={timeSlots}
                  onChange={setTimes}
                  intervalMinutes={intervalMinutes}
                  onIntervalChange={setIntervalMinutes}
                />
                <button
                  type="button"
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
                  onClick={() => {
                    setReelMode("batch");
                    setTab("fila");
                  }}
                >
                  Usar horários em um lote <ArrowRight className="size-4" />
                </button>
              </div>
            </Panel>
            <Panel title="Publicação automática">
              <div className="flex flex-wrap items-start justify-between gap-4 rounded-md border border-border bg-secondary/30 p-4">
                <div className="flex min-w-0 items-start gap-3">
                  {workerStatus === "active" ? (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />
                  ) : (
                    <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-500" />
                  )}
                  <div>
                    <p className="text-sm font-semibold">
                      {workerStatus === "checking"
                        ? "Verificando o status"
                        : workerStatus === "active"
                          ? "Publicação automática ativa"
                          : workerStatus === "inactive"
                            ? "Publicação automática desativada"
                            : "Status da publicação automática indisponível"}
                    </p>
                    <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
                      Os Reels entram na fila ao salvar o agendamento. Confira os horários vencidos
                      antes de ativar a publicação e acompanhe os resultados no Histórico.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void activateWorker()}
                  disabled={
                    activatingWorker || workerStatus === "checking" || workerStatus === "active"
                  }
                  className="rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
                >
                  {activatingWorker
                    ? "Ativando…"
                    : workerStatus === "active"
                      ? "Ativo"
                      : "Ativar publicação automática"}
                </button>
              </div>
            </Panel>
          </section>
        )}
      </main>
    </AppShell>
  );
}

function Panel({
  title,
  action,
  headingRef,
  children,
}: {
  title: string;
  action?: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-5">
      <div className="flex items-center justify-between gap-4 border-b border-border pb-4">
        <h2
          ref={headingRef}
          tabIndex={headingRef ? -1 : undefined}
          className="scroll-mt-6 font-display text-base font-semibold"
        >
          {title}
        </h2>
        {action}
      </div>
      <div className="pt-4">{children}</div>
    </div>
  );
}

function ReelAccountSelect({
  accounts,
  value,
  onChange,
  disabled,
}: {
  accounts: { id: string; username: string }[];
  value: string;
  onChange: (id: string) => void;
  disabled: boolean;
}) {
  return (
    <Field label="Conta do Instagram">
      <WorkspaceSelect
        label="Conta do Instagram"
        value={value}
        disabled={disabled || !accounts.length}
        options={[
          { value: "", label: "Escolher conta" },
          ...accounts.map((account) => ({ value: account.id, label: `@${account.username}` })),
        ]}
        onValueChange={onChange}
      />
    </Field>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs font-semibold text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function Empty({
  icon: Icon,
  title,
  text,
}: {
  icon: typeof CalendarDays;
  title: string;
  text: string;
}) {
  return (
    <div className="py-10 text-center">
      <Icon className="mx-auto size-7 text-muted-foreground" />
      <p className="mt-3 text-sm font-semibold">{title}</p>
      <p className="mx-auto mt-1 max-w-lg text-xs leading-5 text-muted-foreground">{text}</p>
    </div>
  );
}
