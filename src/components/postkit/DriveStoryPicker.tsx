import { useEffect, useRef, useState } from "react";
import {
  listDriveStoryEditor,
  type DriveStoryMedia,
} from "@/lib/api/instagram-story-editor.functions";

export function DriveStoryPicker({
  workspaceId,
  accountId,
  revision,
  disabled,
  onChoose,
}: {
  workspaceId: string;
  accountId: string;
  revision: number;
  disabled: boolean;
  onChoose: (items: DriveStoryMedia[]) => void;
}) {
  const choose = useRef(onChoose);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [available, setAvailable] = useState(0);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    choose.current = onChoose;
  }, [onChoose]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    listDriveStoryEditor({ data: { workspaceId, accountId } })
      .then((files) => {
        if (!active) return;
        const items = files.filter((item) => item.available !== false);
        setAvailable(items.length);
        choose.current(items);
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
  }, [workspaceId, accountId, revision, retry]);

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {loading ? (
        <p role="status">Carregando arquivos…</p>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : available === 0 ? (
        <p className="text-muted-foreground">
          Adicione fotos ou vídeos à pasta vinculada e atualize os arquivos.
        </p>
      ) : null}
      {error && (
        <button
          type="button"
          disabled={disabled || loading}
          className="rounded border border-border px-3 py-2 text-xs"
          onClick={() => setRetry((n) => n + 1)}
        >
          Tentar novamente
        </button>
      )}
    </div>
  );
}
