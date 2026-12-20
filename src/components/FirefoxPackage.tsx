import { ToolPackageDownload } from "@/components/ToolPackageDownload";

export function FirefoxPackage({
  tool,
}: {
  tool: "downloaderFirefox" | "telegramFirefox" | "connectFirefox";
}) {
  return (
    <details className="rounded-xl border border-border bg-card p-4 text-sm">
      <summary className="cursor-pointer font-medium">Firefox 140+ · versão de teste</summary>
      <p className="my-3 text-muted-foreground">
        No Windows ou macOS, abra <code>about:debugging#/runtime/this-firefox</code>, clique em
        Carregar extensão temporária e selecione o ZIP. A extensão será removida ao reiniciar o
        Firefox. Autorize apenas os sites necessários no menu de extensões.
      </p>
      <ToolPackageDownload tool={tool} className="font-semibold underline">
        Baixar teste para Firefox (.zip)
      </ToolPackageDownload>
    </details>
  );
}
