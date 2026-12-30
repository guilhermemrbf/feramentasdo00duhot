import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { importTikTokDrive } from "@/lib/api/tiktok-drive.functions";

export function TikTokDriveImport({
  workspaceId,
  onImported,
}: {
  workspaceId: string;
  onImported: () => void;
}) {
  const fieldId = useId();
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
      const result = await importTikTokDrive({
        data: { workspaceId, action: proof ? "import" : "prepare", folderUrl },
      });
      if (result.error) {
        setError(result.error);
      } else if (result.email && result.marker) {
        setProof({ email: result.email, marker: result.marker });
      } else if (typeof result.imported === "number") {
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
    <form onSubmit={submit} className="space-y-3 rounded-lg border p-4">
      <label htmlFor={fieldId} className="block text-sm font-medium">
        Pasta do Google Drive
      </label>
      <input
        id={fieldId}
        className="saas-input w-full"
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
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>
            Compartilhe a pasta como Leitor com <strong>{proof.email}</strong>.
          </li>
          <li>
            Dentro dela, crie a subpasta <strong>{proof.marker}</strong>.
          </li>
          <li>Coloque os vídeos diretamente na pasta compartilhada.</li>
        </ol>
      )}
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Consultando o Drive…" : proof ? "Importar vídeos" : "Preparar importação"}
      </Button>
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      <p role="status" className="text-sm">
        {notice}
      </p>
    </form>
  );
}
