import { useRef, useState, type MouseEvent } from "react";
import { ClipboardPaste, X } from "lucide-react";
import { META_CREDENTIAL_FIELDS, type GuideArea } from "./instagram-meta-guide";

const full: GuideArea = [0, 0, 100, 100];
const buttonStyle =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-medium hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

type Marker = { area: GuideArea; number?: number };

function position([x, y, width, height]: GuideArea, [left, top, w, h]: GuideArea) {
  return {
    left: ((x - left) / w) * 100 + "%",
    top: ((y - top) / h) * 100 + "%",
    width: (width / w) * 100 + "%",
    height: (height / h) * 100 + "%",
  };
}

export function MetaGuideImage({
  filename,
  alt,
  caption,
  markers,
  crop,
  aspect,
}: {
  filename: string;
  alt: string;
  caption?: string;
  markers: readonly Marker[];
  crop?: GuideArea;
  aspect?: number;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const src = "/tutorial-meta/meta-" + filename + ".webp";
  const mask: GuideArea | undefined = filename.startsWith("15-")
    ? [29, 64.7, 31, 2.6]
    : filename.startsWith("16-")
      ? [4.2, 56.3, 36, 3.1]
      : undefined;

  function open(event: MouseEvent<HTMLAnchorElement>) {
    if (
      !dialog.current?.showModal ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    dialog.current.showModal();
  }

  function picture(view?: GuideArea) {
    const [left, top, width, height] = view ?? full;
    const zoom = !!view && !!aspect;
    return (
      <div
        className="relative overflow-hidden rounded-lg border border-border bg-white"
        style={zoom ? { aspectRatio: (aspect * width) / height } : undefined}
      >
        <img
          src={src}
          alt={alt}
          className={zoom ? "absolute block h-auto max-w-none" : "block h-auto w-full"}
          style={
            zoom
              ? {
                  width: 10000 / width + "%",
                  left: (-left * 100) / width + "%",
                  top: (-top * 100) / height + "%",
                }
              : undefined
          }
        />
        {mask && !zoom && (
          <span
            aria-hidden
            className="pointer-events-none absolute rounded-sm bg-white"
            style={position(mask, full)}
          />
        )}
        {markers.map(({ area, number }, index) => (
          <span
            key={index}
            aria-hidden
            className="pointer-events-none absolute rounded-full border-2 border-red-700 ring-1 ring-white"
            style={position(area, view ?? full)}
          >
            {number !== undefined && (
              <span className="absolute -left-2 -top-3 grid size-5 place-items-center rounded-full bg-red-700 text-[11px] font-semibold text-white ring-1 ring-white">
                {number}
              </span>
            )}
          </span>
        ))}
      </div>
    );
  }

  return (
    <figure className="min-w-0 space-y-1.5">
      <a
        href={src}
        onClick={open}
        target="_blank"
        rel="noreferrer"
        aria-label={"Ampliar captura: " + alt}
        className="block rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
      >
        {picture(crop)}
      </a>
      {caption && (
        <figcaption className="text-xs leading-5 text-muted-foreground">{caption}</figcaption>
      )}
      <dialog
        ref={dialog}
        aria-label={alt}
        className="fixed inset-0 m-auto max-h-[94dvh] w-[min(96vw,78rem)] max-w-none overflow-auto rounded-xl border border-border bg-card p-3 text-foreground backdrop:bg-black/75 sm:p-5"
      >
        <div className="mb-3 flex items-center justify-between gap-3 text-sm">
          <p className="font-semibold">{alt}</p>
          <button type="button" onClick={() => dialog.current?.close()} className={buttonStyle}>
            <X className="size-4" aria-hidden /> Fechar
          </button>
        </div>
        {picture()}
        {caption && <p className="mt-3 text-sm text-muted-foreground">{caption}</p>}
      </dialog>
    </figure>
  );
}

type Field = (typeof META_CREDENTIAL_FIELDS)[number];
export type MetaCredentialName = Field["name"];

export function credentialError(name: MetaCredentialName, value: string): string {
  if (name === "appSecret") {
    return /^[a-f0-9]{32}$/i.test(value)
      ? ""
      : "Cole os 32 caracteres da Chave Secreta do Aplicativo, revelada na tela Básico.";
  }
  if (/^\d{1,32}$/.test(value)) return "";
  return name === "appId"
    ? "Cole somente o número em ID do Aplicativo, na tela Básico."
    : "Cole somente o número em Identificação da configuração, no quadro do Login Unificado.";
}

export function MetaCredentialInput({
  field,
  number,
  value,
  disabled,
  readOnly,
  error,
  onClear,
}: {
  field: Field;
  number: number;
  value?: string;
  disabled?: boolean;
  readOnly?: boolean;
  error?: string;
  onClear?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState("");
  const secret = field.name === "appSecret";
  const id = "meta-credential-" + field.name;

  async function paste() {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!input.current) return;
      const invalid = credentialError(field.name, text);
      if (invalid) {
        setFeedback(invalid);
      } else {
        input.current.value = text;
        onClear?.();
        setFeedback("Valor colado neste campo.");
      }
      input.current.focus();
    } catch {
      input.current?.focus();
      setFeedback("Cole com Ctrl+V ou ⌘+V. No celular, toque e segure no campo e escolha Colar.");
    }
  }

  const marker = (
    <span
      aria-hidden
      className="grid size-6 shrink-0 place-items-center rounded-full bg-red-700 text-xs font-semibold text-white"
    >
      {number}
    </span>
  );

  return (
    <div className="grid min-w-0 gap-4 border-b border-border py-4 last:border-0 sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)] sm:items-center">
      <div className="min-w-0 space-y-2">
        <p className="flex items-center gap-2 text-sm font-semibold">
          {marker} {readOnly ? field.label : "Onde copiar na Meta"}
        </p>
        <p id={id + "-source"} className="text-xs leading-5 text-muted-foreground">
          {field.detail}
        </p>
        <MetaGuideImage
          filename={field.screenshot}
          alt={field.alt}
          crop={field.crop}
          aspect={field.aspect}
          markers={[{ area: field.focus, number }]}
        />
      </div>
      {!readOnly && (
        <div className="min-w-0 space-y-2">
          <label htmlFor={id} className="flex items-center gap-2 text-sm font-semibold">
            {marker} {field.label}
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              ref={input}
              id={id}
              name={field.name}
              type={secret ? "password" : "text"}
              autoComplete="off"
              required
              inputMode={secret ? undefined : "numeric"}
              spellCheck={false}
              autoCapitalize="off"
              aria-invalid={!!error}
              aria-describedby={id + "-source " + id + "-note"}
              defaultValue={value}
              placeholder={field.placeholder}
              disabled={disabled}
              onChange={() => {
                onClear?.();
                setFeedback("");
              }}
              className="min-h-11 min-w-0 flex-1 basis-44 rounded-md border border-border bg-background px-3 text-sm aria-invalid:border-red-500"
            />
            <button
              type="button"
              disabled={disabled}
              onClick={() => void paste()}
              className={buttonStyle}
              aria-label={"Colar " + field.label}
            >
              <ClipboardPaste className="size-4" aria-hidden /> Colar
            </button>
          </div>
          <p id={id + "-note"} role="status" className="text-xs text-muted-foreground">
            {error ||
              feedback ||
              (secret ? "O campo oculta os caracteres da chave." : "Cole apenas os números.")}
          </p>
        </div>
      )}
    </div>
  );
}
