import type { ReelDirectFlow } from "@/lib/reel-schedule-direct";

export function ReelDirectFlowFields({
  flow,
  onChange,
  disabled,
}: {
  flow: ReelDirectFlow;
  onChange: (flow: ReelDirectFlow) => void;
  disabled: boolean;
}) {
  const changeButton = (index: number, field: "title" | "url", value: string) => {
    onChange({
      ...flow,
      buttons: flow.buttons.map((button, position) =>
        position === index ? { ...button, [field]: value } : button,
      ),
    });
  };
  return (
    <fieldset disabled={disabled} className="mt-3 grid gap-3 text-sm">
      <label>
        Palavra do comentário
        <input
          className="field mt-1 block w-full"
          placeholder="Ex. MUSE"
          maxLength={80}
          value={flow.keyword}
          onChange={(event) => onChange({ ...flow, keyword: event.target.value })}
        />
      </label>
      <label>
        Primeira mensagem
        <textarea
          className="field mt-1 block w-full"
          rows={2}
          maxLength={900}
          value={flow.openingMessage}
          onChange={(event) => onChange({ ...flow, openingMessage: event.target.value })}
        />
      </label>
      <label>
        Mensagem de entrega
        <textarea
          className="field mt-1 block w-full"
          rows={2}
          maxLength={640}
          value={flow.deliveryText}
          onChange={(event) => onChange({ ...flow, deliveryText: event.target.value })}
        />
      </label>
      {flow.buttons.map((button, index) => (
        <fieldset key={index} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-2">
          <legend className="px-1 text-xs font-medium">
            {index === 0 ? "Botão do material" : `Botão adicional ${index}`}
          </legend>
          <label>
            Título
            <input
              className="field mt-1 block w-full"
              maxLength={20}
              value={button.title}
              onChange={(event) => changeButton(index, "title", event.target.value)}
            />
          </label>
          <label>
            Link HTTPS
            <input
              className="field mt-1 block w-full"
              type="url"
              placeholder="https://…"
              maxLength={870}
              value={button.url}
              onChange={(event) => changeButton(index, "url", event.target.value)}
            />
          </label>
          {index > 0 && (
            <button
              type="button"
              className="justify-self-start text-xs font-semibold text-brand-red"
              onClick={() =>
                onChange({ ...flow, buttons: flow.buttons.filter((_, position) => position !== index) })
              }
            >
              Remover botão
            </button>
          )}
        </fieldset>
      ))}
      {flow.buttons.length < 3 && (
        <button
          type="button"
          className="justify-self-start rounded border border-border px-3 py-1 text-sm font-semibold"
          onClick={() => onChange({ ...flow, buttons: [...flow.buttons, { title: "", url: "" }] })}
        >
          Adicionar botão
        </button>
      )}
    </fieldset>
  );
}
