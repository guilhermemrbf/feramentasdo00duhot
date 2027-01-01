import { useId, useState, type FormEvent } from "react";
import { FolderSync } from "lucide-react";
import { Button } from "@/components/ui/button";
import { importTikTokDrive } from "@/lib/api/tiktok-drive.functions";
import { importYouTubeDrive } from "@/lib/api/youtube-drive.functions";

function folderKey(workspace:string,provider:string,account:string,folder:string){
  return JSON.stringify(["mousefy-drive",workspace,provider,account,folder]);
}
export function driveLabel(workspace:string,provider:string,account:string,folder:string){
  try{return localStorage.getItem(folderKey(workspace,provider,account,folder)) || ""}catch{return ""}
}

export function TikTokDriveImport({
  workspaceId,
  accountId,
  onImported,
  provider = "tiktok",
}: {
  workspaceId: string;
  accountId: string;
  onImported: () => void;
  provider?: "tiktok" | "youtube";
}) {
  const fieldId = useId();
  const importDrive = provider === "youtube" ? importYouTubeDrive : importTikTokDrive;
  const [folderUrl, setFolderUrl] = useState("");
  const [proof, setProof] = useState<{ email: string; marker: string }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const result = await importDrive({
        data: { workspaceId, accountId, action: proof ? "import" : "prepare", folderUrl },
      });
      if (result.error) {
        setError(result.error);
      } else if (result.email && result.marker) {
        setProof({ email: result.email, marker: result.marker });
      } else if (typeof result.imported === "number") {
        if(result.folderId && result.folderName){
          try{localStorage.setItem(folderKey(workspaceId,provider,accountId,result.folderId),result.folderName)}catch{ /* Fall back to the folder number. */ }
        }
        setNotice(
          result.imported === 0
            ? "Nenhum vídeo disponível. Use MP4 ou MOV de até 50 MB na pasta compartilhada."
            : `${result.imported} vídeo(s) na biblioteca.` +
                (result.skipped
                  ? ` ${result.skipped} arquivo(s) incompatíveis ou sem acesso.`
                  : ""),
        );
        onImported();
      }
    } catch {
      setError("Não foi possível abrir o Google Drive. Tente novamente.");
    } finally {
      setPending(false);
    }
  }

  return (
    <details className="rounded-xl border border-border bg-card px-4 py-3">
      <summary className="min-h-6 cursor-pointer text-sm font-semibold text-foreground">
        <FolderSync className="mr-2 inline size-4 text-brand-red" aria-hidden />
        Google Drive para {provider === "youtube" ? "Shorts" : "vídeos do TikTok"}
      </summary>
      <form onSubmit={submit} className="mt-3 space-y-3">
        <p className="text-muted-foreground">
          Importe vídeos MP4 ou MOV de até 50 MB para a biblioteca da conta selecionada. Para usar a
          pasta em outra conta, selecione essa conta e importe a pasta novamente.
        </p>
        <label htmlFor={fieldId} className="block text-sm font-medium">
          Pasta do Google Drive
        </label>
        <input
          id={fieldId}
          className="field w-full sm:max-w-lg"
          type="url"
          placeholder="https://drive.google.com/drive/folders/…"
          required
          maxLength={400}
          value={folderUrl}
          disabled={pending}
          onChange={(event) => {
            setFolderUrl(event.target.value);
            setProof(undefined);
            setNotice("");
            setError("");
          }}
        />
        {proof && (
          <ol className="list-decimal space-y-2 break-words rounded-lg border border-border bg-background py-3 pl-8 pr-3 text-sm">
            <li>
              Compartilhe a pasta como Leitor com <strong>{proof.email}</strong>.
            </li>
            <li>
              Dentro dela, crie a subpasta <strong>{proof.marker}</strong>.
            </li>
            <li>Coloque os vídeos diretamente na pasta compartilhada.</li>
          </ol>
        )}
        <div>
          <Button type="submit" variant={proof ? "default" : "outline"} disabled={pending}>
            {pending ? "Consultando o Drive…" : proof ? "Importar vídeos" : "Preparar importação"}
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-sm">
            {error}
          </p>
        )}
        <p role="status" className="text-sm">
          {notice}
        </p>
      </form>
    </details>
  );
}
