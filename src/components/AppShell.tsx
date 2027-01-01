import { NavIcon } from "./NavIcon";
import { TutorialLink } from "./TutorialLink";
import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CalendarDays,
  Users,
  ArrowUpRight,
  Activity,
  Bell,
  Box,
  LogOut,
  ChevronDown,
  CircleHelp,
  ChartNoAxesCombined,
  Download,
  FileKey,
  Facebook,
  GitBranch,
  Gift,
  Home,
  Image,
  Instagram,
  ScanSearch,
  LayoutGrid,
  Mail,
  MessageCircle,
  MessagesSquare,
  Menu,
  MessageSquare,
  MonitorSmartphone,
  Moon,
  PanelTop,
  Percent,
  Plug,
  Puzzle,
  Search,
  Send,
  ShieldCheck,
  Scan,
  Settings2,
  Star,
  Sun,
  Wallet,
  X,
} from "lucide-react";
import {
  CATEGORIES,
  TOOL_CATALOG,
  findTool,
  normalizeSearch,
  searchTools,
  type Tool,
} from "@/lib/tool-catalog";
import { recordTool, useToolPreferences } from "@/lib/tool-preferences";
import { DISCORD_COMMUNITY_LINK, SUPPORT_EMAIL_LINK, WHATSAPP_NETWORK_LINK } from "@/lib/support";
import { accountFirstName } from "@/lib/dashboard-greeting";
import { readMouseHotSettings } from "@/lib/mousehot-settings";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { accessForRoute } from "@/lib/platform-access";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import {
  nextWorkspaceTheme,
  readWorkspaceTheme,
  saveWorkspaceTheme,
  type WorkspaceTheme,
} from "@/lib/workspace-theme";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { DashboardHeader, type DashboardHeaderKind } from "@/components/DashboardHeader";
import { BRAND_MARK, BRAND_NAME, BRAND_SLOGAN, TRACKING_NAME } from "@/lib/brand";

export const TOOL_ICONS = {
  controlHub: MonitorSmartphone,
  telegram: Send,
  images: Image,
  downloader: Download,
  intelligence: ScanSearch,
  pages: PanelTop,
  metadata: FileKey,
  creatives: ShieldCheck,
  preview: Scan,
  social: Instagram,
  manychat: MessageSquare,
  sales: ChartNoAxesCombined,
  funnels: GitBranch,
  profiles: MonitorSmartphone,
  tempMail: Mail,
};

export const POST_SHORTCUTS = [
  {
    tab: "fila",
    title: "Agendar Reels",
    description: "Escolha vídeos e horários",
    icon: CalendarDays,
  },
  {
    tab: "stories",
    title: "Preparar Stories",
    description: "Edite a mídia e revise o lote",
    icon: Instagram,
  },
  {
    tab: "contas",
    title: "Gerenciar contas",
    description: "Confira os perfis do Instagram",
    icon: Users,
  },
] as const;

const PRIMARY_LINKS = [
  { path: "/automacao-instagram", title: "Automatic Post", icon: Instagram },
  { path: "/vendas", title: TRACKING_NAME, icon: ChartNoAxesCombined },
  { path: "/vendas/integracoes", title: "Gateways", icon: Plug },
  { path: "/vendas/notificacoes", title: "Notificações", icon: Bell },
  { path: "/ferramentas", title: "Ferramentas", icon: LayoutGrid },
  { path: "/assinatura", title: "Planos", icon: Wallet },
  { path: "/conector-mcp", title: "Conector MCP", icon: Plug },
  { path: "/tutoriais", title: "Tutoriais", icon: CircleHelp },
  { path: "/configuracoes", title: "Configurações", icon: Settings2 },
] as const;
const SCALEHOT_LINKS = [
  { path: "/vendas", title: "Resumo", icon: LayoutGrid },
  { path: "/vendas/meta", title: "Meta", icon: Facebook },
  { path: "/vendas/pixels", title: "Pixels", icon: Scan },
  { path: "/vendas/eventos", title: "Eventos", icon: Activity },
  { path: "/vendas/produtos", title: "Produtos", icon: Box },
  { path: "/vendas/taxas", title: "Taxas", icon: Percent },
  { path: "/vendas/despesas", title: "Despesas", icon: Wallet },
  { path: "/vendas/rastreamento", title: "Rastreamento de vendas", icon: ChartNoAxesCombined },
  { path: "/vendas/conexoes", title: "Integrações", icon: Puzzle },
] as const;
const MOBILE_LINKS = [
  { path: "/painel", title: "Início", icon: Home },
  {
    path: "/vendas",
    title: "Traquear",
    accessibleTitle: "Traquear · Traqueamento avançado",
    icon: ChartNoAxesCombined,
  },
  {
    path: "/automacao-instagram",
    title: "Auto Post",
    accessibleTitle: "Auto Post · Automatic Post",
    icon: Instagram,
  },
  { path: "/ferramentas", title: "Ferramentas", icon: LayoutGrid },
  { path: "/vendas/notificacoes", title: "Alertas", icon: Bell },
] as const;
const SIDEBAR_CATEGORIES = [
  "Automação",
  ...CATEGORIES.filter((category) => category !== "Automação"),
] as const;

function Brand() {
  return (
    <span className="flex items-center gap-3">
      <img
        src={BRAND_MARK}
        alt=""
        width={44}
        height={44}
        className="brand-mark size-11 shrink-0 rounded-lg object-contain"
      />
      <span>
        <strong className="block text-[17px] font-semibold tracking-tight">{BRAND_NAME}</strong>
        <span className="mt-0.5 block text-[11px] leading-snug font-medium text-muted-foreground">
          {BRAND_SLOGAN}
        </span>
      </span>
    </span>
  );
}

export function AppShell({
  children,
  workspaceNavigation,
  dashboard,
  tutorialTab,
}: {
  children: ReactNode;
  workspaceNavigation?: (closeMenu: () => void) => ReactNode;
  dashboard?: DashboardHeaderKind;
  tutorialTab?: string;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname.replace(/\/$/, "") });
  const current = findTool(pathname);
  const provider = useRouterState({select:s=>new URLSearchParams(s.location.searchStr).get("provider")});
  const networkTitle = pathname === "/piloto-tiktok" || (pathname === "/automacao-instagram" && provider==="tiktok")
    ? "Automatic Post · TikTok"
    : pathname === "/automacao-instagram" && provider==="youtube" ? "Automatic Post · YouTube Shorts" : "";
  const referralActive = useRouterState({ select: s => s.location.pathname === "/configuracoes" && s.location.hash === "indicacoes" });
  const section = [...PRIMARY_LINKS, ...SCALEHOT_LINKS].find(({ path }) => path === pathname);
  const currentId = current?.id;
  const isHome = pathname === "/painel";
  const isAdmin = pathname === "/aprovacoes";
  const isScaleHot = SCALEHOT_LINKS.some(({ path }) => path === pathname);
  const isTools =
    pathname === "/ferramentas" || (current && current.id !== "social" && current.id !== "sales");
  const { status, user, expiresAt, trialSource } = usePlatformAccess();
  const signupExpiry =
    status === "trial" &&
    trialSource === "signup" &&
    expiresAt &&
    Number.isFinite(Date.parse(expiresAt))
      ? expiresAt
      : null;
  const accountName = accountFirstName(user, status === "admin") || "Minha conta";
  const dashboardKind =
    dashboard ?? (isHome ? "home" : pathname === "/vendas" ? "scalehot" : undefined);
  const available = TOOL_CATALOG.filter((tool) => status && accessForRoute(tool.path, status));
  const directoryTools = available.filter(({ id }) => id !== "social" && id !== "sales");
  const [mobile, setMobile] = useState(false),
    [query, setQuery] = useState("");
  const dialog = useRef<HTMLDialogElement>(null),
    searchInput = useRef<HTMLInputElement>(null);
  const { favorites, recent, toggle } = useToolPreferences();
  const shortcuts = [...new Set([...favorites, ...recent.slice(0, 4)])]
    .map((id) => available.find((tool) => tool.id === id))
    .filter((tool) => tool !== undefined);
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  const matches = (label: string) => terms.every((term) => normalizeSearch(label).includes(term));
  const pages = [
    ...POST_SHORTCUTS.map(({ tab, title, icon }) => ({
      path: "/automacao-instagram" as const,
      title,
      icon,
      search: { tab },
    })),
    ...(user ? [{ path: "/configuracoes" as const, title: "Indique e Ganhe", hash: "indicacoes", icon: Gift }] : []),
    ...PRIMARY_LINKS.filter(({ path }) => path !== "/automacao-instagram" && path !== "/vendas"),
    ...SCALEHOT_LINKS.filter(({ path }) => path !== "/vendas"),
    { path: "/painel" as const, title: "Dashboard", icon: Home },
  ].filter(
    ({ path, title }) =>
      status &&
      accessForRoute(path, status) &&
      matches(title + (title === "Indique e Ganhe" ? " indicacoes indicar amigo recompensa" : "") + (path === "/vendas/integracoes" ? " integrações de pagamento webhooks" : "")),
  );
  const results = searchTools(query).filter((tool) => available.includes(tool));
  const [theme, setTheme] = useState<WorkspaceTheme>("dark");
  useEffect(() => {
    setTheme(readWorkspaceTheme(window));
  }, []);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const closeMenu = () => setMobile(false);
  useEffect(() => {
    if (!mobile) return;
    const syncDrawer = () => {
      if (menuTrigger.current && window.getComputedStyle(menuTrigger.current).display === "none") setMobile(false);
    };
    syncDrawer();
    window.addEventListener("resize", syncDrawer);
    return () => window.removeEventListener("resize", syncDrawer);
  }, [mobile]);
  useEffect(() => {
    if (currentId) recordTool(currentId);
    setMobile(false);
  }, [currentId, pathname]);
  const openSearch = () => {
    setQuery("");
    setMobile(false);
    requestAnimationFrame(() => {
      if (typeof dialog.current?.showModal !== "function") {
        window.location.assign("/ferramentas");
        return;
      }
      if (!dialog.current.open) dialog.current.showModal();
      searchInput.current?.focus();
    });
  };
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (dialog.current?.open) dialog.current.close();
        else openSearch();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  const nav = (tool: Tool, shortcut = false) => {
    const Icon = TOOL_ICONS[tool.id];
    const title = tool.name;
    const active = currentId === tool.id;
    const favorite = favorites.includes(tool.id);
    return (
      <div key={tool.id} className="workspace-sidebar-tool-row flex min-w-0 items-center gap-1">
        <Link
          to={tool.path}
          onClick={() => setMobile(false)}
          aria-current={active ? "page" : undefined}
          className={cn("tool-nav-link min-w-0 flex-1 gap-2.5", active && "is-active")}
        >
          <NavIcon name={tool.id} icon={Icon} />
          <span className="min-w-0 flex-1 leading-tight break-words">{title}</span>
        </Link>
        {!shortcut && (
          <button
            type="button"
            onClick={() => toggle(tool.id)}
            aria-pressed={favorite}
            aria-label={`${favorite ? "Remover" : "Adicionar"} ${title} ${favorite ? "dos" : "aos"} favoritos`}
            className="grid min-h-11 w-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-brand-red aria-pressed:text-brand-red"
          >
            <Star className={cn("size-3.5", favorite && "fill-current")} aria-hidden />
          </button>
        )}
      </div>
    );
  };
  const sidebar = (
    <>
      <Link
        to="/painel"
        onClick={() => setMobile(false)}
        aria-label={`${BRAND_NAME}, início`}
        className="border-b border-border px-5 py-5"
      >
        <Brand />
      </Link>
      <div key={pathname} className="workspace-sidebar-scroll flex-1 overflow-y-auto">
        <div className="px-3 pb-4">
          <nav aria-label="Navegação principal" className="workspace-sidebar-primary">
            <Link
              to="/painel"
              onClick={() => setMobile(false)}
              aria-current={isHome ? "page" : undefined}
              className={cn("tool-nav-link", isHome && "is-active")}
            >
              <NavIcon name="/painel" icon={Home} />
              Dashboard
            </Link>
            {status === "admin" && (
              <Link
                to="/aprovacoes"
                aria-current={isAdmin ? "page" : undefined}
                onClick={() => setMobile(false)}
                className={cn("tool-nav-link", isAdmin && "is-active")}
              >
                <NavIcon name="/aprovacoes" icon={ShieldCheck} /> Convites de teste
              </Link>
            )}
            {status &&
              PRIMARY_LINKS.filter(({ path }) => accessForRoute(path, status)).map(
                ({ path, title, icon: Icon }) => {
                  const exact = pathname === path && !referralActive;
                  const active =
                    exact ||
                    (path === "/automacao-instagram" && pathname === "/piloto-tiktok") ||
                    (path === "/vendas" && isScaleHot) ||
                    (path === "/ferramentas" && isTools);
                  return (
                    <div key={path}>
                      <Link
                        to={path}
                        onClick={closeMenu}
                        aria-current={exact ? "page" : active ? "location" : undefined}
                        className={cn("tool-nav-link", active && "is-active")}
                      >
                        <NavIcon name={path} icon={Icon} />
                        {title}
                        {((path === "/automacao-instagram" && workspaceNavigation) ||
                          (path === "/vendas" && isScaleHot)) && (
                          <ChevronDown size={15} aria-hidden className="ml-auto" />
                        )}
                      </Link>
                      {path === "/assinatura" && user && (
                        <Link to="/configuracoes" hash="indicacoes" onClick={closeMenu}
                          aria-current={referralActive ? "location" : undefined}
                          className={cn("tool-nav-link", referralActive && "is-active")}>
                          <NavIcon name="indicacoes" icon={Gift} />
                          Indique e Ganhe
                        </Link>
                      )}
                      {path === "/automacao-instagram" && workspaceNavigation?.(closeMenu)}
                      {path === "/vendas" && isScaleHot && (
                        <nav
                          aria-label={title}
                          className="scalehot-subnav workspace-sidebar-subnav"
                        >
                          {SCALEHOT_LINKS.map(
                            ({ path: itemPath, title: itemTitle, icon: ItemIcon }) => (
                              <Link
                                key={itemPath}
                                to={itemPath}
                                onClick={closeMenu}
                                aria-current={pathname === itemPath ? "page" : undefined}
                                className={cn(
                                  "tool-nav-link",
                                  pathname === itemPath && "is-active",
                                )}
                              >
                                <NavIcon name={itemPath} icon={ItemIcon} size="small" />
                                {itemTitle}
                              </Link>
                            ),
                          )}
                        </nav>
                      )}
                    </div>
                  );
                },
              )}
          </nav>
          {isTools && (
            <nav
              aria-label="Catálogo lateral de ferramentas"
              className="workspace-sidebar-catalog mt-5 border-t border-border pt-4"
            >
              {SIDEBAR_CATEGORIES.filter((category) =>
                directoryTools.some((tool) => tool.category === category),
              ).map((category) => (
                <div key={category} className="mb-5">
                  <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {category}
                  </p>
                  {directoryTools
                    .filter((tool) => tool.category === category)
                    .map((tool) => nav(tool))}
                </div>
              ))}
              {readMouseHotSettings(user?.user_metadata).showToolShortcuts &&
                shortcuts.length > 0 && (
                  <details className="group mb-5 rounded-lg border border-border px-1">
                    <summary className="flex min-h-11 list-none items-center gap-2 px-2 text-xs font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
                      <Star className="size-3.5" aria-hidden />
                      Favoritas e recentes
                      <ChevronDown className="ml-auto size-3.5 group-open:rotate-180" aria-hidden />
                    </summary>
                    <div className="pb-1">{shortcuts.map((tool) => nav(tool, true))}</div>
                  </details>
                )}
            </nav>
          )}
        </div>
        <div className="border-t border-border px-5 py-4 text-xs leading-5 text-muted-foreground">
          {user && (
            <div className="workspace-account">
              <span
                aria-hidden
                className="size-9 shrink-0 rounded-full bg-brand-red/10 text-center text-sm font-bold leading-9 text-brand-red"
              >
                {accountName.charAt(0).toUpperCase()}
              </span>
              <div className="flex-1">
                <strong className="truncate text-sm">{accountName}</strong>
                <span>
                  {status === "admin"
                    ? "Administração"
                    : status === "approved"
                      ? "Plano ativo"
                      : status === "trial"
                        ? "Em teste"
                        : "Modo Free"}
                </span>
                <Link
                  to="/assinatura"
                  onClick={closeMenu}
                  className="mt-1 inline-flex font-medium text-brand-red hover:underline"
                >
                  Ver planos
                </Link>
              </div>
              <button
                type="button"
                aria-label="Sair da conta"
                onClick={() => void supabase.auth.signOut()}
              >
                <LogOut size={17} aria-hidden />
              </button>
            </div>
          )}
          <nav
            aria-label="Comunidade e suporte"
            className="workspace-sidebar-support mt-3 grid grid-cols-3 gap-1"
          >
            {[
              {
                href: WHATSAPP_NETWORK_LINK,
                icon: MessageCircle,
                label: "WhatsApp",
                title: "Grupo de network do WhatsApp",
              },
              {
                href: DISCORD_COMMUNITY_LINK,
                icon: MessagesSquare,
                label: "Discord",
                title: "Entrar no Discord",
              },
              { href: SUPPORT_EMAIL_LINK, icon: Mail, label: "E-mail", title: "E-mail de suporte" },
            ].map(({ href, icon: Icon, label, title }) => (
              <a
                key={href}
                href={href}
                target={href === SUPPORT_EMAIL_LINK ? undefined : "_blank"}
                rel="noopener noreferrer"
                title={title}
                aria-label={title}
                className="flex min-h-12 flex-col items-center justify-center gap-1 rounded-lg text-[11px] font-medium leading-tight transition-colors hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon className="size-4" aria-hidden />
                {label}
              </a>
            ))}
          </nav>
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
            <a href="/privacidade" className="underline underline-offset-4 hover:text-foreground">
              Privacidade
            </a>
            <a
              href="/exclusao-de-dados"
              className="underline underline-offset-4 hover:text-foreground"
            >
              Exclusão de dados
            </a>
          </div>
        </div>
      </div>
    </>
  );

  const themeControl = (
    <button
      type="button"
      className="dashboard-header-control shrink-0"
      aria-label="Tema claro"
      aria-pressed={theme === "light"}
      title={theme === "light" ? "Ativar tema escuro" : "Ativar tema claro"}
      onClick={() => {
        const next = nextWorkspaceTheme(theme);
        setTheme(next);
        saveWorkspaceTheme(window, next);
      }}
    >
      {theme === "light" ? <Sun size={17} aria-hidden /> : <Moon size={17} aria-hidden />}
      <span className="hidden xl:inline">{theme === "light" ? "Claro" : "Escuro"}</span>
    </button>
  );

  return (
    <div
      className="app-workspace min-h-screen bg-background text-foreground"
      data-workspace-theme={theme}
      data-mobile-links={user ? "true" : undefined}
    >
      <a href="#workspace-main" className="skip-link">
        Pular para o conteúdo
      </a>
      <aside className="workspace-sidebar workspace-desktop-nav">{sidebar}</aside>
      <div className="workspace-body">
        <header className={cn("workspace-topbar", dashboardKind && "dashboard-topbar")}>
          <div
            className={cn(
              "flex min-w-0 items-center gap-3",
              dashboardKind && "max-sm:gap-2 workspace-dashboard-menu",
            )}
          >
            <Sheet open={mobile} onOpenChange={setMobile}>
              <SheetTrigger asChild>
                <button
                  type="button"
                  ref={menuTrigger}
                  aria-label="Abrir menu de ferramentas"
                  className="workspace-menu-trigger shrink-0 items-center justify-center gap-2 rounded-lg border border-border hover:border-primary hover:bg-accent"
                >
                  <Menu className="size-5" aria-hidden />
                  <span className="hidden text-sm font-semibold sm:inline">Menu</span>
                </button>
              </SheetTrigger>
              <SheetContent
                side="left"
                aria-describedby={undefined}
                className="workspace-sidebar mobile-sidebar flex w-[min(320px,86vw)] gap-0 p-0"
                onCloseAutoFocus={(event) => {
                  if (dialog.current?.open) event.preventDefault();
                }}
              >
                <SheetTitle className="sr-only">Menu de ferramentas</SheetTitle>
                {sidebar}
              </SheetContent>
            </Sheet>
            <Link
              to="/painel"
              aria-label={`${BRAND_NAME}, início`}
              className="flex min-w-0 items-center gap-1.5 sm:hidden"
            >
              <img
                src={BRAND_MARK}
                alt=""
                width={32}
                height={32}
                className="brand-mark size-8 shrink-0 rounded-md object-contain"
              />
              {dashboardKind && (
                <span className="hidden truncate text-xs font-semibold min-[480px]:inline">
                  {BRAND_NAME}
                </span>
              )}
            </Link>
            {!isHome && !dashboardKind && (
              <>
                <Link
                  to="/painel"
                  className="hidden text-xs text-muted-foreground hover:text-foreground sm:block"
                >
                  Início
                </Link>
                <span className="hidden text-muted-foreground/40 sm:block">/</span>
              </>
            )}
            {!dashboardKind && (
              <span className="truncate text-sm font-semibold">
                {networkTitle || current?.name || section?.title || (isAdmin ? "Convites de teste" : "Dashboard")}
              </span>
            )}
          </div>
          {dashboardKind ? (
            <DashboardHeader key={dashboardKind} kind={dashboardKind} onSearch={openSearch}>
              {themeControl}
            </DashboardHeader>
          ) : (
            <div className="flex shrink-0 items-center gap-2">
              {themeControl}
              {(!isHome || isTools) && (
                <button
                  type="button"
                  onClick={openSearch}
                  aria-label="Buscar páginas e ferramentas"
                  className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-input bg-background px-3 text-sm text-muted-foreground hover:border-primary hover:text-foreground"
                >
                  <Search className="size-4" aria-hidden />
                  <span className="hidden sm:inline">Buscar</span>
                </button>
              )}
            </div>
          )}
        </header>
        <div id="workspace-main" tabIndex={-1}>
          {pathname !== "/tutoriais" && (
            <div className="mx-auto flex max-w-[1600px] justify-end px-4 pt-3 sm:px-8">
              <TutorialLink path={pathname} tab={tutorialTab} />
            </div>
          )}
          {signupExpiry && (
            <div
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border bg-brand-red/5 px-5 py-2 text-sm sm:px-8"
              role="status"
            >
              <span>
                Teste grátis até{" "}
                <time dateTime={signupExpiry}>
                  {new Intl.DateTimeFormat("pt-BR", {
                    timeZone: "America/Sao_Paulo",
                    day: "2-digit",
                    month: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  }).format(new Date(signupExpiry))}
                </time>{" "}
                (Brasília)
              </span>
              {pathname !== "/assinatura" && (
                <Link className="font-semibold text-brand-red hover:underline" to="/assinatura">
                  Ver planos
                </Link>
              )}
            </div>
          )}
          {current && (current.id === "profiles" || current.id === "funnels") && (
            <div className="mx-auto max-w-7xl px-5 pt-4 sm:px-8">
              <ToolGuide tool={current} />
            </div>
          )}
          {children}
        </div>
        <footer className="workspace-footer">
          <span>
            {BRAND_NAME} · {BRAND_SLOGAN}
          </span>
        </footer>
      </div>
      {user && (
        <nav className="workspace-mobile-nav" aria-label="Atalhos do celular">
          {MOBILE_LINKS.map(({ path, title, icon: Icon, ...link }) => (
            <Link
              key={path}
              to={path}
              aria-label={"accessibleTitle" in link ? link.accessibleTitle : undefined}
              activeOptions={{ exact: true, includeSearch: false }}
            >
              <NavIcon name={path} icon={Icon} />
              <span>{title}</span>
            </Link>
          ))}
        </nav>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="tool-search-title"
        className="tool-search-dialog"
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          const items = [
            searchInput.current,
            ...event.currentTarget.querySelectorAll<HTMLAnchorElement>("a"),
          ];
          const index = items.findIndex((item) => item === event.target);
          if (index < 0) return;
          if (event.key === "Enter" && index === 0) {
            event.preventDefault();
            items[1]?.click();
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            items[
              (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length
            ]?.focus();
          }
        }}
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current?.close();
        }}
      >
        <div className="border-b border-border p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 id="tool-search-title" className="font-semibold">
              O que você quer fazer?
            </h2>
            <button
              type="button"
              aria-label="Fechar busca"
              className="grid size-10 place-items-center rounded-lg border border-border hover:bg-accent"
              onClick={() => dialog.current?.close()}
            >
              <X className="size-4" />
            </button>
          </div>
          <label htmlFor="tool-search" className="sr-only">
            Nome ou tarefa que deseja realizar
          </label>
          <input
            ref={searchInput}
            id="tool-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar páginas e ferramentas"
            className="workspace-input"
          />
        </div>
        <div className="max-h-[60vh] overflow-auto p-2">
          {pages.length > 0 && (
            <div className="grid gap-1 border-b border-border pb-2 sm:grid-cols-2">
              {pages.map(({ path, title, icon: Icon, ...link }) => (
                <Link
                  key={title}
                  to={path}
                  {...link}
                  onClick={() => dialog.current?.close()}
                  className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm hover:bg-accent focus-visible:bg-accent"
                >
                  <Icon size={17} aria-hidden className="shrink-0 text-muted-foreground" />
                  {title}
                </Link>
              ))}
            </div>
          )}
          {results.map((tool) => {
            const Icon = TOOL_ICONS[tool.id];
            return (
              <Link
                key={tool.id}
                to={tool.path}
                onClick={() => dialog.current?.close()}
                className="flex items-start gap-3 rounded-md p-3 hover:bg-accent"
              >
                <Icon
                  className="tool-tone mt-0.5 size-4"
                  data-tone={normalizeSearch(tool.category)}
                  aria-hidden
                />
                <span className="flex-1">
                  <span className="block text-sm font-medium">{tool.name}</span>
                  <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                    {tool.summary}
                  </span>
                </span>
                <ArrowUpRight className="size-4 text-muted-foreground" />
              </Link>
            );
          })}
          {!pages.length && !results.length && (
            <p className="p-6 text-sm text-muted-foreground">
              Nenhum resultado. Tente “vídeo”, “links” ou “trocar links”.
            </p>
          )}
        </div>
      </dialog>
    </div>
  );
}

export function PageIntro({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const tool = findTool(pathname);
  const Icon = tool ? TOOL_ICONS[tool.id] : PanelTop;
  return (
    <header className="page-intro">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {eyebrow}
        </p>
        {tool && <span className="workspace-badge">{tool.mode}</span>}
      </div>
      <div className="flex items-center gap-4">
        <span className="tool-tone tool-icon grid size-14 shrink-0 place-items-center" aria-hidden>
          <Icon className="size-7" />
        </span>
        <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
      </div>
      <p className="mt-3 max-w-3xl text-sm leading-7 text-muted-foreground">{description}</p>
      {tool && <ToolGuide tool={tool} />}
    </header>
  );
}

function ToolGuide({ tool }: { tool: Tool }) {
  return (
    <div className="mt-6">
      <p className="mb-3 text-sm font-semibold">Como começar</p>
      <ol className="grid gap-3 md:grid-cols-3">
        {tool.steps.map((step, index) => (
          <li
            key={step}
            className="flex items-start gap-3 rounded-xl border border-border bg-background/60 p-3 text-sm leading-6"
          >
            <span
              className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground"
              aria-hidden
            >
              {index + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
      <details className="tool-guide">
        <summary>
          <CircleHelp className="size-4" aria-hidden />
          <span>O que preciso para usar?</span>
        </summary>
        <div className="space-y-4 px-4 pb-5 pt-2 sm:px-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h2 className="text-sm font-semibold">Antes de começar</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{tool.input}</p>
            </div>
            <div>
              <h2 className="text-sm font-semibold">Seu resultado</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{tool.output}</p>
            </div>
          </div>
          <p className="rounded-lg bg-background px-3 py-3 text-sm leading-6 text-muted-foreground">
            {tool.requirement}
          </p>
        </div>
      </details>
    </div>
  );
}
