import { useEffect, useState } from "react";
import { WHATSAPP_NETWORK_LINK } from "../lib/support";
import { safeManychatLink } from "../lib/manychat-rules";

type Button = { title: string; url: string };
export type Delivery = {
  deliveryMode: "direct" | "buttons" | "legacy" | "follow";
  deliveryText: string;
  buttons: Button[];
};
const names = ["📘 GUIA COMPLETO", "🎬 COPIE MINHA SKILL", "🎁 PROMPTS GRÁTIS"];
const intro =
  "🔐 Aqui está o guia que você pediu!\n\nEscolha um dos materiais abaixo para começar. 👇";
const field =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground";
export function MessageEditor({
  initial,
  stage = 2,
  onFlowChange,
}: {
  stage?: number;
  onFlowChange?: (mode: Delivery["deliveryMode"], titles: string[]) => void;
  initial?: Delivery & { openingMessage: string };
}) {
  const [mode, setMode] = useState<Delivery["deliveryMode"]>(initial?.deliveryMode ?? "follow");
  const [buttons, setButtons] = useState<Button[]>(
    initial?.buttons.length ? initial.buttons : [{ title: names[0], url: "" }],
  );
  const [description, setDescription] = useState(initial?.deliveryText || intro);
  const [first, setFirst] = useState(
    initial?.openingMessage ?? "Quer o guia que mostrei no Reel? Toque abaixo para receber.",
  );
  const [custom, setCustom] = useState(
    !!initial &&
      ![
        "Quer receber o material? Responda SIM aqui no Direct.",
        "Aqui está o guia que você pediu! 👇",
      ].includes(first),
  );
  const update = (i: number, change: Partial<Button>) =>
    setButtons(buttons.map((b, j) => (j === i ? { ...b, ...change } : b)));
  const [menu, setMenu] = useState(
    !initial || (initial.buttons.length > 0 && !!initial.buttons[0].title),
  );
  useEffect(() => {
    onFlowChange?.(
      mode,
      mode === "follow" || mode === "buttons" || (mode === "direct" && menu)
        ? buttons.map((button) => button.title)
        : [],
    );
  }, [mode, buttons, menu, onFlowChange]);
  const show = mode === "follow" || mode === "buttons" || (mode === "direct" && menu);
  const options = show ? buttons : buttons.slice(0, 1);
  return (
    <section className="space-y-4 text-sm">
      <fieldset className="space-y-2">
        <legend className="font-semibold">Como entregar o material?</legend>
        {(["follow", "direct", "buttons", "legacy"] as const).map((v) => (
          <label className="flex items-center gap-2" key={v}>
            <input
              type="radio"
              name="mode"
              checked={mode === v}
              value={v}
              onChange={() => {
                setMode(v);
                if (!custom)
                  setFirst(
                    v === "follow"
                      ? "Quer o guia que mostrei no Reel? Toque abaixo para receber."
                      : v === "direct"
                        ? "Aqui está o guia que você pediu! 👇"
                        : "Quer receber o material? Responda SIM aqui no Direct.",
                  );
              }}
            />
            {v === "follow"
              ? "Verificar seguidor antes de entregar"
              : v === "direct"
                ? "Entrega na primeira mensagem"
                : v === "buttons"
                  ? "Menu com botões após confirmação"
                  : "Link após a resposta"}
          </label>
        ))}
      </fieldset>
      {mode === "direct" && (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={menu} onChange={(e) => setMenu(e.target.checked)} />
          Usar botões de acesso
        </label>
      )}
      <label className="block space-y-1">
        <span>Primeira mensagem no Direct</span>
        <textarea
          name="openingMessage"
          required
          maxLength={mode === "follow" || (mode === "direct" && menu) ? 640 : 900}
          className={field}
          rows={3}
          value={first}
          onChange={(e) => {
            setCustom(true);
            setFirst(e.target.value);
          }}
        />
      </label>
      {(mode === "buttons" || mode === "follow") && (
        <>
          <p className="text-xs text-muted-foreground">
            {mode === "follow"
              ? "O botão Quero receber inicia a consulta. Quem ainda não segue recebe o perfil e o botão Já segui para verificar de novo."
              : "Peça uma resposta SIM ou RECEBER."}
          </p>
          <label className="block space-y-1">
            Mensagem do menu
            <textarea
              className={field}
              required
              name="description"
              rows={4}
              maxLength={640}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </>
      )}
      {options.map((b, i) => (
        <fieldset key={i} className="space-y-2 rounded-xl border border-border p-3">
          <legend className="px-1 font-medium">{show ? "Botão " + (i + 1) : "Material"}</legend>
          {show && (
            <input
              name="btnTitle"
              className={field}
              aria-label={"Título do botão " + (i + 1)}
              value={b.title}
              required
              maxLength={20}
              onChange={(e) => update(i, { title: e.target.value })}
            />
          )}
          <input
            type="url"
            name="btnUrl"
            className={field}
            aria-label={"Link do material " + (i + 1)}
            required
            maxLength={900}
            value={b.url}
            placeholder="https://…"
            onChange={(e) => update(i, { url: e.target.value })}
          />
          {b.url && !safeManychatLink(b.url) && (
            <p role="alert">Use um endereço HTTPS público válido.</p>
          )}
          {i > 0 && (
            <button
              type="button"
              className="text-xs underline"
              onClick={() => setButtons(buttons.filter((_, j) => j !== i))}
            >
              Remover botão {i + 1}
            </button>
          )}
        </fieldset>
      ))}
      {show && buttons.length < 3 && (
        <button
          className="font-semibold text-primary"
          type="button"
          onClick={() => {
            const title = names.find((n) => !buttons.some((b) => b.title === n)) ?? "Abrir";
            const url =
              !initial && buttons.length === 2 && title === names[2] ? WHATSAPP_NETWORK_LINK : "";
            setButtons([...buttons, { title, url }]);
          }}
        >
          + Adicionar botão
        </button>
      )}
      <div className="rounded-2xl bg-[#101114] p-4 text-white">
        <p className="mb-4 text-xs font-medium text-zinc-400">Prévia do Direct</p>
        {stage === 0 ? (
          <p>Aguardando comentário no Reel…</p>
        ) : (
          <>
            <div className="mr-5 whitespace-pre-wrap break-words rounded-2xl rounded-bl-sm bg-[#222328] p-3">
              {first}
              {mode === "direct" && !menu && (
                <a
                  target="_blank"
                  rel="noopener noreferrer"
                  href={safeManychatLink(buttons[0].url) ?? undefined}
                  className="block mt-2 break-all text-sky-300"
                >
                  {buttons[0].url || "Link do material"}
                </a>
              )}
            </div>
            {mode === "direct" && menu && (
              <>
                {" "}
                {options.map((b, i) => (
                  <a
                    key={i}
                    aria-disabled={!safeManychatLink(b.url)}
                    href={safeManychatLink(b.url) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 block break-words rounded-xl bg-[#27282e] p-3 text-center font-semibold hover:bg-[#383941]"
                  >
                    {b.title}
                  </a>
                ))}
              </>
            )}
            {stage === 2 && mode !== "direct" && (
              <>
                <div className="my-3 ml-auto w-fit rounded-xl bg-[#6345cd] px-3 py-2">
                  {mode === "follow" ? "Quero receber · Seguidor confirmado" : "SIM"}
                </div>
                {mode === "buttons" || mode === "follow" ? (
                  <>
                    <p className="mb-3 whitespace-pre-wrap break-words">{description}</p>
                    {options.map((b, i) => (
                      <a
                        key={i}
                        aria-disabled={!safeManychatLink(b.url)}
                        href={safeManychatLink(b.url) ?? undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 block break-words rounded-xl bg-[#27282e] p-3 text-center font-semibold hover:bg-[#383941]"
                      >
                        {b.title}
                      </a>
                    ))}
                  </>
                ) : (
                  <p className="break-all text-sky-300">{buttons[0].url || "Link do material"}</p>
                )}
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
