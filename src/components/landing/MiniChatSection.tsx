import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronRight,
  Film,
  MessageCircle,
  Send,
} from "lucide-react";

type PreviewStep = "comment" | "request" | "follow" | "delivery";

export function MiniChatSection() {
  const [step, setStep] = useState<PreviewStep>("comment");
  const action = useRef<HTMLButtonElement>(null);
  const confirmation = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (step === "request" || step === "follow") action.current?.focus();
    if (step === "delivery") confirmation.current?.focus();
  }, [step]);

  return (
    <section id="minichat" aria-labelledby="minichat-title" className="scroll-mt-28 py-16 md:py-24">
      <div className="mx-auto grid max-w-[1240px] items-center gap-10 px-6 lg:grid-cols-[0.86fr_1.14fr] lg:gap-16">
        <div>
          <p className="mb-4 font-semibold text-primary">Mousefy Direct + Automatic Post</p>
          <h2
            id="minichat-title"
            className="max-w-xl font-display text-4xl leading-[1.02] font-extrabold tracking-tight sm:text-5xl"
          >
            Do Reel agendado à conversa no Direct
          </h2>
          <p className="mt-5 max-w-lg text-base leading-relaxed text-muted-foreground sm:text-lg">
            Escolha a palavra e o material ao agendar cada Reel. Quem comentar recebe uma mensagem
            no Direct. Se quiser, peça para seguir o perfil antes de liberar o guia.
          </p>
          <a
            href="#acesso"
            className="mt-7 inline-flex min-h-11 items-center gap-2 rounded-full border border-primary/40 px-5 py-2.5 text-sm font-bold text-primary transition-colors hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
          >
            Criar conta
            <ArrowRight aria-hidden="true" className="size-4" />
          </a>
        </div>

        <div className="min-w-0 rounded-3xl border border-border bg-card/85 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3.5 sm:px-6">
            <div className="flex items-center gap-2 text-sm font-bold">
              <Send aria-hidden="true" className="size-4 text-primary" />
              Mousefy Direct
            </div>
            <span className="text-xs font-medium text-muted-foreground">Prévia interativa</span>
          </div>

          <div className="grid p-4 sm:p-5 md:grid-cols-[0.85fr_1.15fr] md:gap-4">
            <div className="min-w-0">
              <div className="rounded-2xl border border-border bg-background p-3.5 sm:p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                  <CalendarDays aria-hidden="true" className="size-4 text-primary" />
                  Automatic Post
                </div>
                <p className="mt-2 flex items-center gap-2 text-sm font-bold">
                  <Film aria-hidden="true" className="size-4 shrink-0" />
                  Guia de edição
                </p>
                <p className="mt-1 text-xs text-muted-foreground">Reel · Publicado às 18h</p>
              </div>

              <ArrowDown aria-hidden="true" className="mx-auto my-2 size-4 text-muted-foreground" />

              <div className="rounded-2xl border border-border bg-background p-3.5 sm:p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                  <MessageCircle aria-hidden="true" className="size-4 text-primary" />
                  Comentário no Reel
                </div>
                <button
                  type="button"
                  onClick={() => setStep("request")}
                  className="mt-3 flex min-h-11 w-full items-center justify-between gap-2 rounded-xl bg-primary/10 px-3 text-left text-sm font-bold text-primary transition-colors hover:bg-primary/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  aria-label="Simular comentário com a palavra GUIA"
                >
                  Comentar GUIA
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
                </button>
              </div>
            </div>

            <div className="mt-4 flex min-h-60 min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-background md:mt-0">
              <div className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm font-bold">
                <Send aria-hidden="true" className="size-4 text-primary" />
                Direct
              </div>
              {step === "comment" && (
                <p
                  role="status"
                  className="m-auto px-4 py-6 text-center text-sm text-muted-foreground"
                >
                  Comente GUIA para iniciar a conversa.
                </p>
              )}
              {step === "request" && (
                <div className="space-y-3 p-4">
                  <p
                    role="status"
                    className="rounded-2xl rounded-tl-sm bg-muted px-3 py-2.5 text-sm"
                  >
                    Quer receber o guia de edição? Toque em Quero receber.
                  </p>
                  <button
                    ref={action}
                    type="button"
                    onClick={() => setStep("follow")}
                    className="min-h-11 rounded-xl border border-primary/40 px-3 text-sm font-bold text-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    Quero receber
                  </button>
                </div>
              )}
              {step === "follow" && (
                <div className="space-y-3 p-4">
                  <p
                    role="status"
                    className="rounded-2xl rounded-tl-sm bg-muted px-3 py-2.5 text-sm"
                  >
                    Siga o perfil para liberar o material. Depois, volte aqui e toque em Já segui.
                  </p>
                  <button
                    ref={action}
                    type="button"
                    onClick={() => setStep("delivery")}
                    className="min-h-11 rounded-xl border border-primary/40 px-3 text-sm font-bold text-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    Já segui
                  </button>
                </div>
              )}
              {step === "delivery" && (
                <div className="space-y-3 p-4">
                  <p
                    ref={confirmation}
                    tabIndex={-1}
                    className="flex items-center gap-1.5 text-xs font-semibold text-primary"
                  >
                    <Check aria-hidden="true" className="size-4" />
                    Seguidor confirmado
                  </p>
                  <div className="rounded-2xl rounded-tl-sm bg-muted px-3 py-2.5 text-sm">
                    <p>Aqui está o guia de edição que você pediu!</p>
                    <ul aria-label="Exemplos de botões de entrega" className="mt-3 grid gap-1.5">
                      {["Guia completo", "Copie minha skill", "Prompts grátis"].map((label) => (
                        <li
                          key={label}
                          className="rounded-lg bg-background px-2 py-2 text-center text-xs font-semibold"
                        >
                          {label}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="text-xs leading-relaxed text-muted-foreground">
                    <strong className="block text-foreground">Acompanhamento</strong>
                    Conseguiu abrir o guia? Se precisar de ajuda, me chama aqui.
                    <button
                      type="button"
                      onClick={() => setStep("comment")}
                      className="block min-h-11 font-bold text-primary"
                    >
                      Reiniciar demonstração
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
