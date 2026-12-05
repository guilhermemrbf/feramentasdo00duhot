import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { storyLibraryPrefix, storyLibraryItem, type StoryLibraryItem } from "@/lib/story-library";

export function StoryLibrary({
  workspaceId,
  accountId,
  username,
  disabled,
  onChoose,
}: {
  workspaceId: string;
  accountId: string;
  username: string;
  disabled: boolean;
  onChoose: (items: StoryLibraryItem[]) => void;
}) {
  const [items, setItems] = useState<StoryLibraryItem[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const prefix = storyLibraryPrefix(workspaceId, accountId);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setSelected([]);
    setItems([]);
    async function load() {
      const all: StoryLibraryItem[] = [];
      for (let offset = 0; active; offset += 100) {
        const { data, error } = await supabase.storage
          .from("postkit-media")
          .list(prefix, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
        if (error) throw new Error("Não foi possível carregar a biblioteca de Stories.");
        for (const row of data ?? []) {
          const item = storyLibraryItem(prefix, row.name, row.metadata);
          if (item) all.push(item);
        }
        if (!data || data.length < 100) break;
      }
      if (active) setItems(all);
    }
    void load()
      .catch((e) => {
        if (active) setNotice(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [prefix]);
  return (
    <section
      className="space-y-3 rounded-xl border border-border bg-card p-4"
      aria-label="Biblioteca exclusiva de Stories"
    >
      <h3 className="font-semibold">Biblioteca de Stories · @{username}</h3>
      <p className="text-sm text-muted-foreground">
        Arquivos já salvos nesta conta. Selecione até 45 para preparar um lote.
      </p>
      <fieldset disabled={disabled} className="space-y-3">
        {loading ? (
          <p role="status">Carregando biblioteca…</p>
        ) : !items.length ? (
          <p className="text-sm text-muted-foreground">
            Sem mídias já salvas. Use o Google Drive para adicionar vídeos.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="filter-chip"
                onClick={() => setSelected(items.slice(0, 45).map((i) => i.path))}
              >
                Selecionar até 45
              </button>
              <button type="button" className="filter-chip" onClick={() => setSelected([])}>
                Limpar seleção
              </button>
            </div>
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {items.map((item) => (
                <label
                  key={item.path}
                  className="flex items-center gap-3 rounded-lg border border-border p-3 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={selected.includes(item.path)}
                    disabled={!selected.includes(item.path) && selected.length >= 45}
                    onChange={(e) =>
                      setSelected((old) =>
                        e.target.checked ? [...old, item.path] : old.filter((p) => p !== item.path),
                      )
                    }
                  />
                  <span className="min-w-0 break-all">{item.filename}</span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                    {(item.size / 1048576).toFixed(1)} MB
                  </span>
                </label>
              ))}
            </div>
            <button
              type="button"
              className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
              disabled={!selected.length}
              onClick={() =>
                onChoose(selected.flatMap((path) => items.filter((item) => item.path === path)))
              }
            >
              Preparar {selected.length} Stories selecionados
            </button>
          </>
        )}
      </fieldset>
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
    </section>
  );
}
