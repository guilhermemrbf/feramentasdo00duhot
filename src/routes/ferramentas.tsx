import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowUpRight, Search } from "lucide-react";
import { AppShell, TOOL_ICONS } from "@/components/AppShell";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { accessForRoute } from "@/lib/platform-access";
import { CATEGORIES, searchTools } from "@/lib/tool-catalog";

export const Route = createFileRoute("/ferramentas")({
  head: () => ({ meta: [{ title: "Ferramentas | Mousefy" }] }),
  component: ToolsPage,
});

function ToolsPage() {
  const { status } = usePlatformAccess();
  const [query, setQuery] = useState("");
  const tools = searchTools(query).filter((tool) => status && accessForRoute(tool.path, status));
  const topics = [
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
              {tools.length}{" "}
              {tools.length === 1 ? "ferramenta disponível" : "ferramentas disponíveis"}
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
        {!tools.length && query && (
          <p>
            Nenhum resultado.{" "}
            <button type="button" className="min-h-11 underline" onClick={() => setQuery("")}>
              Limpar busca
            </button>
          </p>
        )}
        {topics.map((topic, index) => {
          const topicTools = tools.filter((tool) => tool.category === topic);
          if (!topicTools.length) return null;
          const topicId = `workspace-tool-topic-${index}`;
          return (
            <section key={topic} className="workspace-directory-topic" aria-labelledby={topicId}>
              <h2 id={topicId}>{topic}</h2>
              <ul className="workspace-directory-cards">
                {topicTools.map((tool) => {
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
              </ul>
            </section>
          );
        })}
      </main>
    </AppShell>
  );
}
