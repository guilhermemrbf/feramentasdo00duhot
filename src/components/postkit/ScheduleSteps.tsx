export const reelSteps = [
  { id: "videos", title: "Escolher vídeos" },
  { id: "content", title: "Legenda e capa" },
  { id: "timing", title: "Dias e horários" },
  { id: "review", title: "Revisar e agendar" },
] as const;
export type ReelStep = (typeof reelSteps)[number]["id"];
export function ScheduleSteps({ step: reelStep }: { step: ReelStep }) {
  return (
    <ol aria-label="Etapas da programação" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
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
  );
}
