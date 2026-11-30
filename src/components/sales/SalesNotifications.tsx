import { usePlanAccess, usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bell, BellRing, Send, Smartphone } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  disableSalesPush,
  registerSalesPush,
  salesPushStatus,
  setSalesPushPreference,
  initializeSalesPush,
  testSalesPush,
} from "@/lib/api/sales.functions";

function publicKeyBytes(key: string) {
  return Uint8Array.from(atob(key.replaceAll("-", "+").replaceAll("_", "/") + "="), (character) =>
    character.charCodeAt(0),
  );
}

export function SalesNotifications({
  renderSettings,
}: {
  renderSettings: (parts: { device: ReactNode; approved: ReactNode; test: ReactNode }) => ReactNode;
}) {
  const { canExecute, requirePlan } = usePlanAccess();
  const query = useQueryClient();
  const status = useServerFn(salesPushStatus);
  const register = useServerFn(registerSalesPush);
  const disable = useServerFn(disableSalesPush);
  const sendTest = useServerFn(testSalesPush);
  const savePreference = useServerFn(setSalesPushPreference);
  const initialize = useServerFn(initializeSalesPush);
  const { status: accessStatus } = usePlatformAccess();
  const [revision, setRevision] = useState(0);
  const [registration, setRegistration] = useState<ServiceWorkerRegistration>();
  const [subscription, setSubscription] = useState<PushSubscription | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [compatible, setCompatible] = useState(false);
  const [active, setActive] = useState(false);
  const [notifyApproved, setNotifyApproved] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const [testMessage, setTestMessage] = useState<{ text: string; error?: boolean }>();

  useEffect(() => {
    let current = true;
    async function check() {
      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        if (current) setReady(true);
        return;
      }
      setCompatible(true);
      const config = await status({ data: {} });
      if (!current) return;
      setKey(config.publicKey);
      if (config.publicKey) {
        await navigator.serviceWorker.register("/sales-sw.js", { scope: "/" });
        const worker = await navigator.serviceWorker.ready;
        const saved = await worker.pushManager.getSubscription();
        const device = saved ? await status({ data: { endpoint: saved.endpoint } }) : config;
        if (!current) return;
        setRegistration(worker);
        setSubscription(saved);
        setActive(device.active);
        setNotifyApproved(device.notifyApproved);
      }
      setReady(true);
    }
    void check().catch(() => {
      if (current) {
        setReady(true);
        setMessage({
          text: "Não foi possível consultar os alertas neste dispositivo.",
          error: true,
        });
      }
    });
    return () => {
      current = false;
    };
  }, [revision, status]);

  async function change(action: "enable" | "disable" | "test") {
    const setActionMessage = action === "test" ? setTestMessage : setMessage;
    setPending(true);
    setTestMessage(undefined);
    if (action !== "test") setMessage(undefined);
    try {
      if (action === "enable" && key && registration) {
        if (
          Notification.permission !== "granted" &&
          (await Notification.requestPermission()) !== "granted"
        ) {
          throw new Error("Permita as notificações para ativar os alertas neste dispositivo.");
        }
        const next =
          subscription ??
          (await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: publicKeyBytes(key),
          }));
        const keys = next.toJSON().keys;
        if (!keys?.p256dh || !keys.auth)
          throw new Error("O navegador não retornou as chaves de push.");
        await register({ data: { endpoint: next.endpoint, p256dh: keys.p256dh, auth: keys.auth } });
        setSubscription(next);
        setActive(true);
        setNotifyApproved((await status({ data: { endpoint: next.endpoint } })).notifyApproved);
        setMessage({ text: "Alertas ativados neste dispositivo." });
      }
      if (action === "disable" && subscription) {
        await disable({ data: { endpoint: subscription.endpoint } });
        setActive(false);
        setNotifyApproved(false);
        if (await subscription.unsubscribe()) setSubscription(null);
        setMessage({ text: "Alertas desativados neste dispositivo." });
      }
      if (action === "test" && subscription) {
        await sendTest({ data: { endpoint: subscription.endpoint } });
        setActionMessage({
          text: "Teste enviado. Confira se o aviso de venda aprovada apareceu neste dispositivo.",
        });
      }
      await query.invalidateQueries({ queryKey: ["sales-overview"] });
    } catch (error) {
      const text =
        typeof Notification !== "undefined" && Notification.permission === "denied"
          ? "O navegador bloqueou as notificações. Libere a permissão nas configurações do dispositivo."
          : error instanceof Error
            ? error.message
            : "Não foi possível atualizar os alertas.";
      setActionMessage({ text, error: true });
    } finally {
      setPending(false);
    }
  }

  async function toggleApproved(enabled: boolean) {
    if (!requirePlan()) return;
    if (!subscription || !active) return;
    setPending(true);
    setMessage(undefined);
    try {
      await savePreference({ data: { endpoint: subscription.endpoint, enabled } });
      setNotifyApproved(enabled);
      setMessage({
        text: enabled
          ? "Alertas de vendas ativados."
          : "Alertas de vendas pausados neste aparelho.",
      });
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : "Não foi possível salvar a preferência.",
        error: true,
      });
    } finally {
      setPending(false);
    }
  }

  async function setup() {
    setPending(true);
    setMessage(undefined);
    try {
      await initialize();
      setReady(false);
      setRevision((value) => value + 1);
      setMessage({ text: "Serviço pronto. Ative as notificações neste dispositivo." });
    } catch {
      setMessage({
        text: "Não foi possível preparar as notificações. Tente novamente.",
        error: true,
      });
    } finally {
      setPending(false);
    }
  }

  const DeviceIcon = active ? BellRing : Bell;
  const testAction = (
    <div className="space-y-2">
      <button
        type="button"
        className="sales-button sales-button-outline"
        disabled={!active || pending}
        onClick={() => void change("test")}
      >
        <Send className="size-4" aria-hidden /> Enviar teste de venda aprovada
      </button>
      {ready && !active && (
        <p className="text-xs text-muted-foreground">
          Ative as notificações neste dispositivo para testar.
        </p>
      )}
      {testMessage && (
        <p
          role={testMessage.error ? "alert" : "status"}
          className={testMessage.error ? "text-sm text-destructive" : "text-sm text-success"}
        >
          {testMessage.text}
        </p>
      )}
    </div>
  );
  return renderSettings({
    test: testAction,
    approved: (
      <select
        className="field"
        value={notifyApproved ? "on" : "off"}
        disabled={!canExecute || !active || pending}
        onChange={(event) => void toggleApproved(event.target.value === "on")}
      >
        <option value="on">Habilitado</option>
        <option value="off">Desabilitado</option>
      </select>
    ),
    device: (
      <>
        <div className="settings-inset">
          <strong>Modo atual</strong>
          <p>
            {typeof window !== "undefined" &&
            window.matchMedia("(display-mode: standalone)").matches
              ? "Aplicativo instalado"
              : "Navegador"}
          </p>
          <InstallSalesApp primary={false} />
        </div>
        <div className="settings-inset">
          <strong>Notificações neste dispositivo</strong>
          <p role="status">
            {!ready
              ? "Verificando o dispositivo…"
              : active
                ? "Ativadas"
                : !compatible
                  ? "Este navegador não oferece notificações push."
                  : !key
                    ? "Serviço de notificações indisponível neste ambiente."
                    : "Desativadas"}
          </p>
          {ready && compatible && !key && accessStatus === "admin" && (
            <button
              type="button"
              className="sales-button"
              disabled={pending}
              onClick={() => void setup()}
            >
              {pending ? "Preparando…" : "Preparar notificações"}
            </button>
          )}
          {ready && registration && (key || active) && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={active ? "sales-button sales-button-outline" : "sales-button"}
                disabled={pending}
                onClick={() => void change(active ? "disable" : "enable")}
              >
                <DeviceIcon className="size-4" aria-hidden />
                {active ? "Desativar notificações" : "Ativar notificações"}
              </button>
            </div>
          )}
          {message && (
            <p
              role={message.error ? "alert" : "status"}
              className={message.error ? "text-destructive" : "text-success"}
            >
              {message.text}
            </p>
          )}
        </div>
      </>
    ),
  });
}

function InstallSalesApp({ primary }: { primary: boolean }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className={`sales-button w-full ${primary ? "" : "sales-button-outline"}`}
        >
          <Smartphone className="size-4" aria-hidden /> Como instalar o app
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-md bg-card text-foreground">
        <DialogHeader>
          <DialogTitle>Como instalar o Mousefy</DialogTitle>
          <DialogDescription>
            Abra o Mousefy pelo ícone na Tela de Início e volte a Notificações para ativar os
            alertas.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="rounded-xl border border-border bg-background/40 p-4">
            <h3 className="mb-2 text-sm font-semibold">iPhone e iPad (Safari)</h3>
            <ol className="list-inside list-decimal space-y-1 text-sm text-muted-foreground">
              <li>Toque em Compartilhar.</li>
              <li>Escolha Adicionar à Tela de Início.</li>
              <li>Confirme em Adicionar.</li>
            </ol>
          </div>
          <div className="rounded-xl border border-border bg-background/40 p-4">
            <h3 className="mb-2 text-sm font-semibold">Android (Chrome)</h3>
            <ol className="list-inside list-decimal space-y-1 text-sm text-muted-foreground">
              <li>Abra o menu de três pontos.</li>
              <li>Escolha Adicionar à tela inicial e confirme.</li>
            </ol>
          </div>
          <div className="rounded-xl border border-border bg-background/40 p-4">
            <h3 className="mb-2 text-sm font-semibold">Windows e Mac (Chrome ou Edge)</h3>
            <p className="text-sm text-muted-foreground">
              Abra o menu do navegador e procure a opção de instalar o Mousefy ou de instalar a
              página como aplicativo.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
