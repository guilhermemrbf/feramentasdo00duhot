export const mousefyConnectExtensionId = "mngfeaifccghkbmodlffffbdomkcjoig";

type ExtensionResponse<T> = { ok: true; value: T } | { ok: false; error: string };
type ChromeRuntime = {
  lastError?: { message?: string };
  sendMessage: (
    extensionId: string,
    message: object,
    callback: (response?: ExtensionResponse<unknown>) => void,
  ) => void;
};

export function requestMousefyConnect<T>(message: object): Promise<T> {
  const kind = (message as { kind?: string }).kind;
  const timeout = kind === "meta-story-account" || kind === "meta-pilot-deliver" ? 45000 : 10000;
  const runtime = (window as Window & { chrome?: { runtime?: ChromeRuntime } }).chrome?.runtime;
  if (!runtime?.sendMessage) {
    return new Promise<T>((resolve, reject) => {
      const { port1, port2 } = new MessageChannel();
      const timer = window.setTimeout(() => {
        port1.close();
        reject(
          new Error("Abra o Automatic Post com o Mousefy Connect instalado e recarregue a página."),
        );
      }, timeout);
      port1.onmessage = ({ data }: { data: ExtensionResponse<T> }) => {
        window.clearTimeout(timer);
        port1.close();
        if (data?.ok === true) resolve(data.value);
        else reject(new Error(data?.error || "O Mousefy Connect não respondeu."));
      };
      window.postMessage(
        {
          type: "mousefy-connect-request",
          id: crypto.randomUUID(),
          message: { ...message, protocol: 1 },
        },
        window.location.origin,
        [port2],
      );
    });
  }
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(
      () =>
        reject(new Error("A extensão não respondeu. Abra a Mousefy Connect e tente novamente.")),
      timeout,
    );
    try {
      runtime.sendMessage(mousefyConnectExtensionId, { ...message, protocol: 1 }, (response) => {
        window.clearTimeout(timer);
        if (runtime.lastError || !response) {
          reject(new Error("Instale a versão atual da Mousefy Connect e recarregue a página."));
        } else if (response.ok) {
          resolve(response.value as T);
        } else {
          reject(new Error(response.error));
        }
      });
    } catch (error) {
      window.clearTimeout(timer);
      reject(error);
    }
  });
}

export function mousefyConnectAgendaKey(actorId: string, workspaceId: string, accountId: string) {
  return JSON.stringify(["mousefy-connect-agenda", actorId, workspaceId, accountId]);
}
