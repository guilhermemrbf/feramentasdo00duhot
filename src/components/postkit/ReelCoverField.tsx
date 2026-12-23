import { useEffect, useId, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { ImagePlus } from "lucide-react";

export function ReelCoverField({
  file,
  onChange,
  disabled,
}: {
  file: File | null;
  onChange: (file: File | null) => void;
  disabled: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const selection = useRef(0);
  const errorId = useId();
  const [error, setError] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");

  useEffect(() => {
    if (!file) {
      setPreviewUrl("");
      return;
    }

    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    return () => {
      selection.current += 1;
    };
  }, [disabled]);

  async function chooseCover(event: ChangeEvent<HTMLInputElement>) {
    const candidate = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!candidate || disabled) return;

    const request = ++selection.current;
    setError("");
    if (!/\.jpe?g$/i.test(candidate.name) || candidate.size < 3 || candidate.size > 8_000_000) {
      setError("Escolha um arquivo JPEG de até 8 MB.");
      return;
    }

    try {
      const [first, second, third] = new Uint8Array(await candidate.slice(0, 3).arrayBuffer());
      if (request !== selection.current) return;
      if (first !== 0xff || second !== 0xd8 || third !== 0xff) {
        setError("O arquivo selecionado não é uma imagem JPEG válida.");
        return;
      }
      onChange(candidate);
    } catch {
      if (request === selection.current) setError("Não foi possível ler o arquivo selecionado.");
    }
  }

  return (
    <div className="min-w-0 space-y-2 rounded-xl border border-border bg-card p-3">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <ImagePlus className="size-4 text-brand-red" aria-hidden />
        Capa do Reel (opcional)
      </p>
      <p className="text-xs text-muted-foreground">JPEG de até 8 MB.</p>
      <input
        ref={inputRef}
        type="file"
        accept=".jpg,.jpeg,image/jpeg"
        onChange={chooseCover}
        disabled={disabled}
        hidden
      />
      {file && (
        <div className="flex items-center gap-3">
          {previewUrl && (
            <img
              src={previewUrl}
              alt="Prévia da capa do Reel"
              className="h-24 w-14 shrink-0 rounded-md border border-border object-cover"
            />
          )}
          <span className="min-w-0 break-all text-xs text-muted-foreground">{file.name}</span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="rounded-md border border-border px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
          onClick={() => inputRef.current?.click()}
          aria-describedby={error ? errorId : undefined}
          disabled={disabled}
        >
          {file ? "Trocar capa" : "Escolher capa"}
        </button>
        {file && (
          <button
            type="button"
            className="text-xs font-semibold text-brand-red disabled:opacity-50"
            onClick={() => {
              selection.current += 1;
              setError("");
              onChange(null);
            }}
            disabled={disabled}
          >
            Remover capa
          </button>
        )}
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-xs text-brand-red">
          {error}
        </p>
      )}
    </div>
  );
}
