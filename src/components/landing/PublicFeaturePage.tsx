import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { BRAND_MARK, BRAND_NAME } from "@/lib/brand";
import { publicPages } from "@/lib/public-seo";

const commercialPaths = ["/agendar-reels-instagram", "/traqueamento-avancado", "/planos"] as const;
type CommercialPath = (typeof commercialPaths)[number];

export function PublicFeaturePage({
  path,
  title,
  sections,
  children,
}: {
  path: CommercialPath;
  title: string;
  sections: { title: string; text: string }[];
  children?: ReactNode;
}) {
  return (
    <main className="mx-auto max-w-5xl px-5 py-8 text-foreground sm:px-8 sm:py-12">
      <nav aria-label="Você está em" className="flex flex-wrap items-center gap-3 text-sm">
        <Link to="/" className="inline-flex items-center gap-2 font-semibold">
          <img src={BRAND_MARK} alt="" width={36} height={36} className="rounded-lg" />
          {BRAND_NAME}
        </Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page" className="text-muted-foreground">
          {publicPages[path].label}
        </span>
      </nav>
      <header className="mt-8 rounded-2xl border border-border bg-card p-6 sm:p-10">
        <h1 className="max-w-3xl font-display text-4xl font-bold tracking-tight sm:text-6xl">
          {title}
        </h1>
        <p className="mt-5 max-w-2xl text-base leading-7 text-muted-foreground">
          {publicPages[path].description}
        </p>
        <Link
          to="/"
          hash="acesso"
          className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-primary px-5 py-2 font-semibold text-primary-foreground"
        >
          Criar conta Free
        </Link>
      </header>
      <div className="mt-8 grid gap-x-10 gap-y-6 sm:grid-cols-2">
        {sections.map((section) => (
          <section key={section.title} className="border-t border-border pt-5">
            <h2 className="font-display text-xl font-semibold">{section.title}</h2>
            <p className="mt-2 leading-7 text-muted-foreground">{section.text}</p>
          </section>
        ))}
      </div>
      {children}
      <footer className="mt-10 border-t border-border pt-6">
        <nav aria-label="Explore a Mousefy" className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
          {commercialPaths
            .filter((item) => item !== path)
            .map((item) => (
              <Link key={item} to={item} className="underline underline-offset-4">
                {publicPages[item].label}
              </Link>
            ))}
          <Link to="/privacidade" className="underline underline-offset-4">
            Privacidade
          </Link>
        </nav>
      </footer>
    </main>
  );
}
