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
  const runtime = (window as Window & { chrome?: { runtime?: ChromeRuntime } }).chrome?.runtime;
  if (!runtime?.sendMessage) {
    return Promise.reject(
      new Error("Instale a Mousefy Connect neste Chrome e recarregue a página."),
    );
  }
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(
      () =>
        reject(new Error("A extensão não respondeu. Abra a Mousefy Connect e tente novamente.")),
      10_000,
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

export function mousefyConnectAgendaKey(actorId: string, workspaceId: string) {
  return JSON.stringify(["mousefy-connect-agenda", actorId, workspaceId]);
}
