import { useEffect, useState } from "react";
import { isMousefyConnectPhoto } from "@/lib/mousefy-connect-export";
import {
  listDriveStoryEditor,
  type DriveStoryMedia,
} from "@/lib/api/instagram-story-editor.functions";
import { storyBatchLimit, defaultStorySelection } from "@/lib/instagram-story-layout";

export function DriveStoryPicker({
  workspaceId,
  accountId,
  revision,
  disabled,
  photosOnly,
  onChoose,
}: {
  workspaceId: string;
  accountId: string;
  revision: number;
  disabled: boolean;
  photosOnly: boolean;
  onChoose: (items: DriveStoryMedia[]) => void;
}) {
  const [items, setItems] = useState<DriveStoryMedia[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setSelected([]);
    setItems([]);
    listDriveStoryEditor({ data: { workspaceId, accountId } })
      .then((files) => {
        if (active) {
          const result = photosOnly
            ? files.filter((item) => isMousefyConnectPhoto(item.filename))
            : files;
          setItems(result);
          setSelected(defaultStorySelection(result));
        }
      })
      .catch(() => {
        if (active) setError("Não foi possível carregar a biblioteca de Stories do Drive.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [workspaceId, accountId, revision, retry, photosOnly]);
  const visible = items.filter((item) =>
    item.filename.toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR")),
  );
  return (
    <section
      className="space-y-3 rounded-lg border border-border bg-card p-4"
      aria-labelledby="drive-story-picker-title"
    >
      <h3 id="drive-story-picker-title" className="text-sm font-semibold">
        Editar Stories do Google Drive
      </h3>
      <p className="text-xs text-muted-foreground">
        {photosOnly
          ? "Escolha fotos JPG ou PNG da pasta vinculada para usar a figurinha de link."
          : "Selecione fotos e vídeos da pasta vinculada para editar cada Story."}
      </p>
      {loading ? (
        <p role="status">Carregando arquivos…</p>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : !items.length ? (
        <p className="text-sm text-muted-foreground">
          {photosOnly
            ? "Adicione uma foto JPG ou PNG à pasta vinculada e atualize a lista."
            : "Conecte ou atualize a pasta de Stories acima."}
        </p>
      ) : (
        <fieldset disabled={disabled} className="space-y-3">
          <label className="block text-xs">
            Buscar arquivo
            <input
              className="field mt-1"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nome do arquivo"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="rounded-md border border-border px-3 py-2 text-xs"
              onClick={() => setSelected(defaultStorySelection(items))}
            >
              Selecionar todos
            </button>
            <button
              type="button"
              className="rounded-md border border-border px-3 py-2 text-xs"
              onClick={() => setSelected([])}
            >
              Limpar seleção
            </button>
            <span className="text-xs text-muted-foreground">
              {selected.length}/{items.filter((item) => item.available !== false).length}{" "}
              disponíveis selecionados
            </span>
          </div>
          {selected.length > storyBatchLimit && (
            <p role="alert" className="text-sm text-amber-300">
              Todos os arquivos estão selecionados. O editor aceita até {storyBatchLimit} por lote.
              Desmarque os excedentes para continuar; nenhum arquivo será descartado
              automaticamente.
            </p>
          )}
          <div className="max-h-64 space-y-1 overflow-auto">
            {visible.map((item) => (
              <label
                key={item.assetId}
                className="flex items-center gap-2 rounded border border-border p-2 text-sm"
              >
                <input
                  type="checkbox"
                  checked={selected.includes(item.assetId)}
                  disabled={item.available === false}
                  onChange={(event) =>
                    setSelected((previous) =>
                      event.target.checked
                        ? [...previous, item.assetId]
                        : previous.filter((id) => id !== item.assetId),
                    )
                  }
                />
                <span className="min-w-0 flex-1 truncate">{item.filename}</span>
                <span className="text-xs text-muted-foreground">
                  {item.available === false
                    ? "Já programado"
                    : item.mime.startsWith("image/")
                      ? "Foto"
                      : "Vídeo"}
                </span>
              </label>
            ))}
          </div>
          <button
            type="button"
            className="rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
            disabled={!selected.length || selected.length > storyBatchLimit}
            onClick={() =>
              onChoose(selected.flatMap((id) => items.filter((item) => item.assetId === id)))
            }
          >
            Editar {selected.length} Stories selecionados
          </button>
        </fieldset>
      )}
      <button
        type="button"
        disabled={disabled || loading}
        className="rounded border border-border px-3 py-2 text-xs"
        onClick={() => setRetry((n) => n + 1)}
      >
        Recarregar lista
      </button>
    </section>
  );
}
