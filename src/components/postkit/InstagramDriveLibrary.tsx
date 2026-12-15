import { InstagramTutorialVideo } from "./InstagramTutorialVideo";
import { useState, type FormEvent } from "react";
import { FolderSync } from "lucide-react";
import { Button } from "@/components/ui/button";
import { manageInstagramDrive } from "@/lib/api/instagram-drive.functions";

type DriveAction = "status" | "check" | "challenge" | "connect" | "sync" | "disconnect";

export function InstagramDriveLibrary({
  workspaceId,
  accountId,
  onLibraryChange,
  content = "Reels",
}: {
  workspaceId: string;
  accountId: string;
  onLibraryChange: () => void;
  content?: "Reels" | "Stories";
}) {
  const [email, setEmail] = useState("");
  const [folder, setFolder] = useState<string | null>(null);
  const [inventory, setInventory] = useState<{ total: number; names: string[] }>();
  const [url, setUrl] = useState("");
  const [marker, setMarker] = useState("");
  const [pending, setPending] = useState<DriveAction | null>(null);
  const [notice, setNotice] = useState("");
  const story = content === "Stories";
  const itemLabel = story ? "arquivo" : "vídeo";

  async function run(action: DriveAction) {
    setPending(action);
    setNotice("");
    try {
      const result = await manageInstagramDrive({
        data: {
          action,
          workspaceId,
          accountId,
          folderUrl: url,
          content: story ? "story" : "reel",
        },
      });
      if (result.error) {
        setNotice(result.error);
        return;
      }
      if (!result.available || !result.email) {
        setNotice("A integração com Google Drive ainda não foi ativada nesta instalação.");
        return;
      }
      setEmail(result.email);
      if ("inventory" in result && result.inventory) setInventory(result.inventory);
      if (result.marker) setMarker(result.marker);
      if (result.folder !== undefined) setFolder(result.folder);
      if (action === "check") {
        setNotice(
          result.checkedFailedVideo
            ? "A integração conseguiu ler o " + itemLabel + " que falhou."
            : "A integração conseguiu ler um " + itemLabel + " da biblioteca.",
        );
      }
      if (action === "connect" || action === "sync") {
        setMarker("");
        setNotice(
          story && result.imported === 0
            ? "A pasta foi vinculada, mas não há arquivos prontos. Confira se JPG, PNG, MP4 ou MOV de até 50 MB estão diretamente na pasta e permitem download."
            : result.skipped
              ? `${result.imported} ${itemLabel}(s) na biblioteca. ${result.skipped} arquivo(s) sem acesso ou incompatíveis.`
              : `${result.imported} ${itemLabel}(s) do Drive na biblioteca.`,
        );
        onLibraryChange();
      }
      if (action === "disconnect") {
        setUrl("");
        setInventory(undefined);
        setMarker("");
        setNotice(
          "Pasta desvinculada da biblioteca. Você pode retirar o acesso de leitura no Drive.",
        );
        onLibraryChange();
      }
    } catch {
      setNotice("Não foi possível abrir o Google Drive. Tente novamente.");
    } finally {
      setPending(null);
    }
  }

  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(marker ? "connect" : "challenge");
  }

  const guide = (
    <details
      open={story || undefined}
      className="rounded-xl border border-border bg-card px-4 py-3"
      onToggle={(event) => {
        if (event.currentTarget.open && !email && !pending) void run("status");
      }}
    >
      <summary className="cursor-pointer text-sm font-semibold text-foreground">
        <FolderSync className="mr-2 inline size-4 text-brand-red" aria-hidden />
        Google Drive para {content}
      </summary>
      <div className="mt-3 space-y-3 text-sm">
        {email && folder && (
          <>
            <p>
              Pasta conectada <strong className="break-words">{folder}</strong>
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={!!pending} onClick={() => void run("sync")}>
                Atualizar {itemLabel}s
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!!pending}
                onClick={() => void run("check")}
              >
                Verificar acesso ao {itemLabel}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!!pending}
                onClick={() => void run("disconnect")}
              >
                Desvincular pasta
              </Button>
            </div>
            {inventory && (
              <details
                open={story || undefined}
                className="rounded-md border border-border px-3 py-2"
              >
                <summary className="cursor-pointer font-semibold">
                  {inventory.total === 1
                    ? "1 " + itemLabel + " importado"
                    : inventory.total + " " + itemLabel + "s importados"}
                </summary>
                {inventory.names.length ? (
                  <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-muted-foreground">
                    {inventory.names.map((name, index) => (
                      <li key={index} className="break-all">
                        {name}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-muted-foreground">
                    Adicione {itemLabel}s à pasta e clique em Atualizar {itemLabel}s.
                  </p>
                )}
                {inventory.total > inventory.names.length && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Mostrando os primeiros {inventory.names.length} {itemLabel}s.
                  </p>
                )}
              </details>
            )}
            <p className="text-xs text-muted-foreground">
              Acesso da integração <code className="break-all text-foreground">{email}</code>. Ao
              desvincular, as publicações agendadas a partir desta pasta perderão a fonte.
            </p>
          </>
        )}
        {email && !folder && (
          <form className="space-y-3" onSubmit={connect}>
            <p className="text-muted-foreground">
              Compartilhe uma pasta privada como <strong>Leitor</strong> com{" "}
              <code className="break-all text-foreground">{email}</code>. Coloque{" "}
              {story ? "JPG, PNG, MP4 ou MOV" : "MP4 ou MOV"} de até 50 MB diretamente nessa pasta.
              {story && " Use uma pasta diferente da pasta de Reels desta conta."}
            </p>
            <label className="block space-y-1 font-medium">
              <span>Link da pasta do Google Drive</span>
              <input
                type="url"
                required
                maxLength={400}
                value={url}
                disabled={!!pending}
                onChange={(event) => {
                  setUrl(event.target.value);
                  setMarker("");
                }}
                placeholder="https://drive.google.com/drive/folders/…"
                className="block min-h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              />
            </label>
            {marker && (
              <label className="block space-y-1">
                <span>Crie uma subpasta vazia com este nome dentro da pasta vinculada.</span>
                <input
                  readOnly
                  value={marker}
                  onFocus={(event) => event.target.select()}
                  className="block min-h-10 w-full rounded-md border border-border bg-secondary px-3 font-mono text-xs"
                />
              </label>
            )}
            <Button type="submit" size="sm" disabled={!!pending}>
              {marker ? "Conectar e importar " + itemLabel + "s" : "Gerar nome de confirmação"}
            </Button>
          </form>
        )}
        <p role="status" className="text-sm text-muted-foreground">
          {pending ? "Consultando a biblioteca…" : notice}
        </p>
      </div>
    </details>
  );
  if (story) return guide;
  return (
    <>
      <InstagramTutorialVideo topic="drive" />
      {guide}
    </>
  );
}
