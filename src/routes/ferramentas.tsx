import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowUpRight, Search, Star } from "lucide-react";
import { AppShell, TOOL_ICONS } from "@/components/AppShell";
import { IncognitonPartner, matchesIncogniton } from "@/components/IncognitonPartner";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { accessForRoute } from "@/lib/platform-access";
import { useToolPreferences } from "@/lib/tool-preferences";
import { CATEGORIES, searchTools } from "@/lib/tool-catalog";

export const Route = createFileRoute("/ferramentas")({
  head: () => ({ meta: [{ title: "Ferramentas | Mousefy" }] }),
  component: ToolsPage,
});

function ToolsPage() {
  const { status } = usePlatformAccess();
  const [query, setQuery] = useState("");
  const { favorites, recent, toggle } = useToolPreferences();
  const [view, setView] = useState("Todas");
  const selection = view === "Favoritas" ? favorites : view === "Recentes" ? recent : null;
  const matches = searchTools(query).filter((tool) => status && accessForRoute(tool.path, status));
  const tools = selection
    ? selection.flatMap((id) => matches.filter((tool) => tool.id === id))
    : matches;
  const showIncogniton = view === "Todas" && matchesIncogniton(query);
  const resultCount = tools.length + Number(showIncogniton);
  const topics = selection
    ? [view]
    : [
        "Automação",
        ...CATEGORIES.filter((category) => category !== "Automação" && category !== "Todas"),
      ];
  return (
    <AppShell>
      <main className="workspace-overview mx-auto max-w-7xl px-4 py-6 sm:px-8 sm:py-9">
        <header className="operate-heading">
          <div>
            <h1>Ferramentas</h1>
            <p role="status">
              {resultCount}{" "}
              {resultCount === 1 ? "ferramenta disponível" : "ferramentas disponíveis"}
            </p>
          </div>
          <label className="relative w-full sm:max-w-sm">
            <Search aria-hidden className="absolute top-3 left-3 size-5 text-muted-foreground" />
            <input
              type="search"
              aria-label="Filtrar ferramentas"
              placeholder="Buscar por nome ou tarefa"
              className="field pl-11"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </header>
        <div
          role="group"
          aria-label="Mostrar ferramentas"
          className="mb-5 flex w-fit max-w-full rounded-xl border border-border bg-card p-1"
        >
          {["Todas", "Favoritas", "Recentes"].map((label) => (
            <button
              key={label}
              type="button"
              aria-pressed={view === label}
              onClick={() => setView(label)}
              className="min-h-11 rounded-lg px-3 text-sm font-semibold text-muted-foreground hover:text-foreground aria-pressed:bg-muted aria-pressed:text-foreground"
            >
              {label}
            </button>
          ))}
        </div>
        {favorites.length >= 9 && (
          <p role="status" className="mb-4 text-sm text-muted-foreground">
            Você já escolheu 9 favoritas. Remova uma estrela para adicionar outra.
          </p>
        )}
        {!resultCount && !query && selection && (
          <p className="rounded-xl border border-border p-5 text-sm">
            {view === "Favoritas"
              ? "Use a estrela para guardar suas ferramentas preferidas neste navegador."
              : "As ferramentas que você abrir neste navegador aparecerão aqui."}{" "}
            <button type="button" className="min-h-11 underline" onClick={() => setView("Todas")}>
              Ver todas
            </button>
          </p>
        )}
        {!resultCount && query && (
          <p>
            Nenhum resultado.{" "}
            <button type="button" className="min-h-11 underline" onClick={() => setQuery("")}>
              Limpar busca
            </button>
          </p>
        )}
        {topics.map((topic, index) => {
          const topicTools = selection ? tools : tools.filter((tool) => tool.category === topic);
          const showPartner = topic === "Ambientes" && showIncogniton;
          if (!topicTools.length && !showPartner) return null;
          const topicId = `workspace-tool-topic-${index}`;
          return (
            <section key={topic} className="workspace-directory-topic" aria-labelledby={topicId}>
              <h2 id={topicId}>{topic}</h2>
              <ul className="workspace-directory-cards">
                {topicTools.map((tool) => {
                  const favorite = favorites.includes(tool.id);
                  const Icon = TOOL_ICONS[tool.id];
                  const headingId = `workspace-tool-${tool.id}`;
                  return (
                    <li key={tool.id}>
                      <article className="workspace-feature" aria-labelledby={headingId}>
                        <div className="workspace-feature-brand">
                          <span className="workspace-feature-icon">
                            <Icon size={19} aria-hidden />
                          </span>
                          <h3 id={headingId}>{tool.name}</h3>
                          <button
                            type="button"
                            aria-label={"Favoritar " + tool.name}
                            aria-pressed={favorite}
                            disabled={!favorite && favorites.length >= 9}
                            onClick={() => toggle(tool.id)}
                            className="ml-auto grid size-11 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-muted disabled:opacity-40 aria-pressed:text-[#FF8C24]"
                          >
                            <Star size={18} aria-hidden fill={favorite ? "currentColor" : "none"} />
                          </button>
                        </div>
                        <p className="workspace-feature-description">{tool.summary}</p>
                        <Link
                          to={tool.path}
                          className="workspace-feature-open"
                          aria-label={`Abrir ${tool.name}`}
                        >
                          Abrir <ArrowUpRight size={16} aria-hidden />
                        </Link>
                      </article>
                    </li>
                  );
                })}
                {showPartner && <IncognitonPartner />}
              </ul>
            </section>
          );
        })}
      </main>
    </AppShell>
  );
}
