import { useState, type FormEvent } from "react";
import { Cable, Download, LoaderCircle } from "lucide-react";
import { ToolPackageDownload } from "@/components/ToolPackageDownload";
import { usePlanAccess } from "@/components/access/PlatformAccessProvider";
import { downloads } from "@/lib/downloads";
import { pairComputer, type HotConnection } from "@/lib/hot-profiles";
import { FormError, HotDialog, hotButton, hotInput, hotPrimary } from "./HotDialog";

export function ConnectComputer({
  onClose,
  onConnect,
}: {
  onClose: () => void;
  onConnect: (value: HotConnection) => Promise<void>;
}) {
  const { requirePlan } = usePlanAccess();
  const [code, setCode] = useState("");
  const [url, setUrl] = useState("http://127.0.0.1:47900");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function connect(event: FormEvent) {
    event.preventDefault();
    if (!requirePlan()) return;
    setBusy(true);
    setError("");
    try {
      await onConnect(await pairComputer(url, code));
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <HotDialog
      title="Conectar seu computador"
      description="Uma conexão local para executar seus navegadores e celulares de verdade."
      onClose={onClose}
      busy={busy}
    >
      <ol className="mb-6 space-y-4 text-sm">
        <li className="flex gap-3">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/15 font-bold text-brand-red">
            1
          </span>
          <div>
            <p className="font-semibold">Baixe o conector do Hot Profiles</p>
            <p className="mt-1 leading-6 text-muted-foreground">
              Extraia o arquivo em uma pasta do seu computador. Requer Node.js 22 ou superior.
            </p>
            <ToolPackageDownload
              tool="connector"
              className={`${hotButton} mt-2`}
            >
              <Download className="size-4" />
              Baixar conector
            </ToolPackageDownload>
            <a
              href={downloads.hotProfiles.integrity}
              target="_blank"
              rel="noreferrer"
              className="mt-2 block text-xs text-muted-foreground underline underline-offset-4"
            >
              Conferir SHA-256 do arquivo
            </a>
          </div>
        </li>
        <li className="flex gap-3">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/15 font-bold text-brand-red">
            2
          </span>
          <div>
            <p className="font-semibold">Inicie o conector</p>
            <p className="mt-1 leading-6 text-muted-foreground">
              No Windows, abra “Iniciar Hot Profiles.cmd”. No macOS, abra o Terminal na pasta
              extraída e execute <code>node bridge.mjs</code>. Mantenha a janela aberta.
            </p>
          </div>
        </li>
        <li className="flex gap-3">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/15 font-bold text-brand-red">
            3
          </span>
          <div>
            <p className="font-semibold">Digite o código mostrado na janela</p>
            <p className="mt-1 leading-6 text-muted-foreground">
              Se o navegador pedir acesso à rede local, permita para conectar a este computador.
            </p>
          </div>
        </li>
      </ol>
      <form onSubmit={connect} className="space-y-4">
        <label className="block space-y-2 text-sm font-semibold">
          <span>Código de conexão</span>
          <input
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            placeholder="000000"
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
            className={`${hotInput} font-mono text-xl tracking-widest`}
          />
        </label>
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer py-1">Endereço do conector</summary>
          <label className="mt-2 block space-y-2">
            <span>Endereço local</span>
            <input
              type="url"
              required
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              className={hotInput}
            />
          </label>
        </details>
        <FormError error={error} />
        <button disabled={busy || code.length !== 6} className={`${hotPrimary} w-full`}>
          {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Cable className="size-4" />}
          {busy ? "Conectando…" : "Conectar computador"}
        </button>
      </form>
    </HotDialog>
  );
}
