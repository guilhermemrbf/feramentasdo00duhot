import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { AppShell, TOOL_ICONS } from "@/components/AppShell";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { accessForRoute } from "@/lib/platform-access";
import { CATEGORIES, TOOL_CATALOG } from "@/lib/tool-catalog";

export const Route = createFileRoute("/ferramentas")({
  head: () => ({ meta: [{ title: "Ferramentas | Mousefy" }] }),
  component: ToolsPage,
});

function ToolsPage() {
  const { status } = usePlatformAccess();
  const tools = TOOL_CATALOG.filter((tool) => status && accessForRoute(tool.path, status));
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
            <p>Escolha a ferramenta que você quer usar.</p>
          </div>
        </header>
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
