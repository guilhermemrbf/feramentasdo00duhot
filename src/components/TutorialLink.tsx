import { BookOpen, ArrowUpRight } from "lucide-react";

export function TutorialLink({
  path,
  tab,
  review,
}: {
  path: string;
  tab?: string;
  review?: boolean;
}) {
  const params = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  const provider = params.get("provider");
  const topic =
    path === "/automacao-instagram" && (provider === "tiktok" || provider === "youtube")
      ? `${path}?provider=${provider}&section=${params.get("section") || "overview"}`
      : path === "/piloto-tiktok"
        ? `/automacao-instagram?provider=tiktok&section=${tab || "overview"}`
        : path + (tab && tab !== "dashboard" ? "?tab=" + tab : review ? "?modo=revisao" : "");
  return (
    <a
      className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-foreground transition-colors hover:border-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary"
      href={"/tutoriais?guia=" + encodeURIComponent(topic)}
      target="_blank"
      rel="noopener noreferrer"
    >
      <BookOpen size={17} className="text-brand-red" aria-hidden />
      Ver tutorial
      <ArrowUpRight size={15} aria-hidden />
      <span className="sr-only"> (abre em nova aba)</span>
    </a>
  );
}
