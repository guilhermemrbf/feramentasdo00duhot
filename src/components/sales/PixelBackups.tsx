import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { Archive, Download, Flame, Plus, RefreshCw } from "lucide-react";
import { usePlanAccess, usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SalesPageHeader } from "@/components/sales/SalesLayout";
import {
  createPixelBackup,
  importPixelBackupEvents,
  listPixelBackups,
} from "@/lib/api/pixel-backups.functions";

const date = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeZone: "America/Sao_Paulo",
});

export function PixelBackups() {
  const { user } = usePlatformAccess();
  const { canExecute, requirePlan } = usePlanAccess();
  const client = useQueryClient();
  const load = useServerFn(listPixelBackups);
  const create = useServerFn(createPixelBackup);
  const importEvents = useServerFn(importPixelBackupEvents);
  const [dialog, setDialog] = useState<"create" | "import" | null>(null);
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [products, setProducts] = useState<string[]>([]);
  const [backupId, setBackupId] = useState("");
  const key = ["sales-pixel-backups", user?.id] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: () => load(),
    enabled: canExecute && Boolean(user),
  });
  const backups = query.data?.backups ?? [];

  const save = useMutation({
    mutationFn: () => create({ data: { name: name.trim(), products } }),
    onSuccess: () => {
      setDialog(null);
      setNotice("Backup de pixel criado.");
      void client.invalidateQueries({ queryKey: key });
    },
  });
  const importSales = useMutation({
    mutationFn: () => importEvents({ data: { backupId } }),
    onSuccess: ({ importedCount }) => {
      setDialog(null);
      setNotice(
        importedCount === 1 ? "1 evento importado." : `${importedCount} eventos importados.`,
      );
      void client.invalidateQueries({ queryKey: key });
    },
  });
  const busy = save.isPending || importSales.isPending;
  function open(next: "create" | "import") {
    if (!requirePlan()) return;
    save.reset();
    importSales.reset();
    setName("");
    setProducts([]);
    setBackupId(backups[0]?.id ?? "");
    setNotice("");
    setDialog(next);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !requirePlan()) return;
    if (dialog === "create" && name.trim() && products.length) save.mutate();
    if (dialog === "import" && backupId) importSales.mutate();
  }

  return (
    <section className="space-y-4" aria-label="Backups de Pixels">
      <SalesPageHeader
        title="Pixels"
        subtitle="Organize eventos de vendas por produto e acompanhe os backups da operação."
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => open("create")}>
          <Plus aria-hidden="true" /> Criar backup de pixel
        </Button>
        <Button
          variant="outline"
          disabled={canExecute && !backups.length}
          onClick={() => open("import")}
        >
          <Download aria-hidden="true" /> Importar eventos
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            if (requirePlan())
              setNotice("A sincronização precisa de uma conta TikTok Ads conectada à Mousefy.");
          }}
        >
          <RefreshCw aria-hidden="true" /> Sincronizar TikTok
        </Button>
        <Button
          onClick={() => {
            if (requirePlan())
              setNotice(
                "A transferência precisa de um destino autorizado e de eventos compatíveis com esse destino.",
              );
          }}
        >
          <Flame aria-hidden="true" /> Aquecer / transferir
        </Button>
      </div>
      {!canExecute && (
        <p className="scalehot-notice">
          Escolha um plano para criar backups de pixel.{" "}
          <Link to="/assinatura" className="underline underline-offset-4">
            Ver planos
          </Link>
        </p>
      )}
      {notice && (
        <p className="scalehot-notice" role="status">
          {notice}
        </p>
      )}
      {canExecute && query.isPending ? (
        <p className="sales-panel p-5 text-sm text-muted-foreground" role="status">
          Carregando backups…
        </p>
      ) : query.isError ? (
        <div className="sales-panel flex flex-wrap items-center justify-between gap-3 p-5">
          <p role="alert" className="text-sm text-destructive">
            Não foi possível carregar os backups.
          </p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            Tentar novamente
          </Button>
        </div>
      ) : backups.length ? (
        <div
          className="sales-panel overflow-x-auto"
          tabIndex={0}
          role="region"
          aria-label="Backups de pixel"
        >
          <table className="scalehot-table">
            <thead>
              <tr>
                <th scope="col">Backup</th>
                <th scope="col">Produtos</th>
                <th scope="col">Eventos</th>
                <th scope="col">Criado em</th>
              </tr>
            </thead>
            <tbody>
              {backups.map((backup) => (
                <tr key={backup.id}>
                  <th scope="row">{backup.name}</th>
                  <td>{backup.products.join(", ")}</td>
                  <td className="tabular-nums">{backup.eventCount}</td>
                  <td>{date.format(new Date(backup.createdAt))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="sales-panel grid justify-items-center gap-3 px-5 py-9 text-center">
          <Archive className="text-muted-foreground" aria-hidden="true" />
          <div>
            <h2 className="font-semibold">Nenhum backup de pixel</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Crie um backup e selecione os produtos cujas vendas devem gravar eventos.
            </p>
          </div>
          <Button onClick={() => open("create")}>
            <Plus aria-hidden="true" /> Criar backup de pixel
          </Button>
        </div>
      )}
      <Dialog
        open={dialog !== null}
        onOpenChange={(value) => {
          if (!value && !busy) setDialog(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog === "create" ? "Criar backup de pixel" : "Importar eventos"}
            </DialogTitle>
            <DialogDescription>
              {dialog === "create"
                ? "Dê um nome e escolha os produtos que devem gravar eventos neste backup."
                : "Copie os eventos de vendas já registrados na sua conta para o backup selecionado."}
            </DialogDescription>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={submit}>
            {dialog === "create" ? (
              <>
                <div className="grid gap-2">
                  <Label htmlFor="pixel-backup-name">Nome do backup</Label>
                  <Input
                    id="pixel-backup-name"
                    required
                    maxLength={80}
                    placeholder="Ex.: Backup oferta principal"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </div>
                <fieldset className="grid max-h-52 gap-2 overflow-auto rounded-md border border-border p-3">
                  <legend className="px-1 text-sm font-medium">Produtos</legend>
                  {query.data?.products.length ? (
                    query.data.products.map((product) => (
                      <label key={product} className="flex min-h-9 items-center gap-2 text-sm">
                        <Checkbox
                          checked={products.includes(product)}
                          disabled={products.length >= 100 && !products.includes(product)}
                          onCheckedChange={(checked) =>
                            setProducts((previous) =>
                              checked === true
                                ? [...previous, product]
                                : previous.filter((item) => item !== product),
                            )
                          }
                        />
                        <span className="break-all">{product}</span>
                      </label>
                    ))
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Nenhum produto no catálogo. Os produtos aparecem após o registro de vendas.
                    </p>
                  )}
                </fieldset>
              </>
            ) : (
              <label className="grid gap-2 text-sm">
                Backup de destino
                <select
                  className="field min-h-11"
                  required
                  value={backupId}
                  onChange={(event) => setBackupId(event.target.value)}
                >
                  {backups.map((backup) => (
                    <option key={backup.id} value={backup.id}>
                      {backup.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {(save.error || importSales.error) && (
              <p role="alert" className="text-sm text-destructive">
                {(save.error ?? importSales.error)?.message}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialog(null)}
                disabled={busy}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={
                  busy || (dialog === "create" ? !name.trim() || !products.length : !backupId)
                }
              >
                {busy ? "Salvando…" : dialog === "create" ? "Criar backup" : "Importar eventos"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
