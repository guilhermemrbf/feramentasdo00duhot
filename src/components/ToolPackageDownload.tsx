import { useState, type ReactNode } from "react";
import { usePlanAccess } from "@/components/access/PlatformAccessProvider";
import { downloadToolPackage } from "@/lib/api/tool-downloads.functions";
import { downloadBlob } from "@/lib/media/files";

export function ToolPackageDownload({
  tool,
  className,
  children,
}: {
  tool: "connector" | "downloader" | "downloaderFirefox" | "connectFirefox" | "telegramFirefox" | "telegramChrome";
  className?: string;
  children: ReactNode;
}) {
  const { requirePlan } = usePlanAccess();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    if (!requirePlan() || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await downloadToolPackage({ data: tool });
      if (!response.ok) throw new Error("Download indisponível");
      const filename = response.headers
        .get("Content-Disposition")
        ?.match(/filename="([^"]+)"/)?.[1];
      downloadBlob(await response.blob(), filename ?? "mousefy.zip");
    } catch {
      setError("Não foi possível baixar o arquivo. Verifique seu plano e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button type="button" className={className} onClick={download} disabled={busy}>
        {busy ? "Preparando download…" : children}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
