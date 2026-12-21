import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, ChevronRight, Lightbulb, Search } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { guideFor, guides, destination, sectionFor } from "@/lib/tutorials";
import { normalizeSearch, TEMP_MAIL_URL } from "@/lib/tool-catalog";
import { InstagramTutorialVideo } from "@/components/postkit/InstagramTutorialVideo";

export const Route = createFileRoute("/tutoriais")({
  validateSearch: (s: Record<string, unknown>): { guia?: string } => ({
    guia: typeof s.guia === "string" ? s.guia : undefined,
  }),
  head: () => ({
    meta: [{ title: "Tutoriais | Mousefy" }, { name: "robots", content: "noindex" }],
  }),
  component: Tutorials,
});
function Tutorials() {
  const { guia } = Route.useSearch();
  const { status } = usePlatformAccess();
  const [query, setQuery] = useState("");
  const admin = status === "admin";
  const guide = guideFor(guia, admin);
  const keys = Object.keys(guides).filter(
    (k) =>
      guideFor(k, admin) &&
      k !== "/automacao-instagram?tab=dashboard" &&
      (k !== "/email-temporario" || TEMP_MAIL_URL),
  );
  const term = normalizeSearch(query);
  const results = keys.filter((k) =>
    normalizeSearch(
      [sectionFor(k), guides[k].title, guides[k].intro, ...guides[k].steps, k].join(" "),
    ).includes(term),
  );
  const group = sectionFor(guia || "");
  const topics =
    guia === "/automacao-instagram" || guia === "/automacao-instagram?tab=setup"
      ? (["app-meta", "instagram", "drive"] as const)
      : guia?.match(/tab=(contas|nova-conta)$/)
        ? (["instagram"] as const)
        : guia?.match(/tab=(fila|biblioteca)$/)
          ? (["drive"] as const)
          : [];
  const card = (k: string) => (
    <Link
      key={k}
      to="/tutoriais"
      search={{ guia: k }}
      className="flex min-h-16 items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-sm font-semibold transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
    >
      <span>{guides[k].title}</span>
      <ChevronRight size={17} className="shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
  return (
    <AppShell>
      <main className="mx-auto max-w-5xl px-4 py-7 sm:px-8 sm:py-10">
        {guide && guia ? (
          <article key={guia} className="mx-auto max-w-3xl">
            <Link
              to="/tutoriais"
              search={{ guia: undefined }}
              onClick={() => setQuery("")}
              className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft size={16} aria-hidden />
              Todos os tutoriais
            </Link>
            <p className="mt-6 text-sm font-semibold text-brand-red">{group}</p>
            <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
              {guide.title}
            </h1>
            <p className="mt-3 leading-relaxed text-muted-foreground">{guide.intro}</p>
            <ol className="my-6 divide-y divide-border rounded-2xl border border-border bg-card px-4 sm:px-6">
              {guide.steps.map((step, i) => (
                <li key={i} className="flex items-start gap-4 py-5 text-[15px] leading-relaxed">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-bold text-brand-red">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <aside className="flex gap-3 rounded-xl bg-muted/60 p-4 text-sm leading-relaxed">
              <Lightbulb size={18} className="mt-0.5 shrink-0 text-brand-red" aria-hidden />
              {guide.tip}
            </aside>
            {topics.map((topic) => (
              <InstagramTutorialVideo key={topic} topic={topic} />
            ))}
            <a
              href={destination(guia)}
              className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              Abrir na Mousefy
              <ArrowRight size={16} aria-hidden />
            </a>
            {group === "Automatic Post" || group === "Traqueamento avançado" ? (
              <section className="mt-10">
                <h2 className="mb-3 text-lg font-semibold">Mais sobre {group}</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  {keys.filter((k) => k !== guia && sectionFor(k) === group).map(card)}
                </div>
              </section>
            ) : null}
          </article>
        ) : (
          <>
            <BookOpen className="mb-4 text-brand-red" size={28} aria-hidden />
            <h1 className="font-display text-3xl font-semibold tracking-tight">Tutoriais</h1>
            <p className="mt-2 text-muted-foreground">
              {guia
                ? "Este guia não está disponível. Escolha um dos tutoriais abaixo."
                : "O que você quer fazer na Mousefy?"}
            </p>
            <label className="my-6 flex min-h-12 items-center gap-3 rounded-xl border border-border bg-card px-4 focus-within:border-primary">
              <Search size={18} aria-hidden />
              <input
                type="search"
                className="min-w-0 flex-1 bg-transparent py-3 outline-none"
                aria-label="Buscar tutorial"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar por ferramenta ou tarefa"
              />
            </label>
            {["Automatic Post", "Traqueamento avançado", "Ferramentas", "Conta e painel"].map(
              (section) => {
                const items = results.filter((k) => sectionFor(k) === section);
                return items.length ? (
                  <section className="mt-8" key={section}>
                    <h2 className="mb-3 text-lg font-semibold">{section}</h2>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {items.map(card)}
                    </div>
                  </section>
                ) : null;
              },
            )}
            {!results.length && (
              <p role="status">
                Nenhum tutorial encontrado.{" "}
                <button onClick={() => setQuery("")} className="underline">
                  Limpar busca
                </button>
              </p>
            )}
          </>
        )}
      </main>
    </AppShell>
  );
}
