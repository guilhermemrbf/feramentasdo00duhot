// Relay for browsers without externally_connectable. Only the top-level production page.
(() => {
  const appOrigins = new Set(["https://mausehot.vercel.app", "https://mousefy.online"]);
  const origin = location.origin;
  if (window.top !== window || !appOrigins.has(origin)) return;
  window.addEventListener("message", async (event) => {
    const data = event.data;
    if (
      event.source !== window ||
      event.origin !== origin ||
      location.pathname !== "/automacao-instagram" ||
      data?.type !== "mousefy-connect-request" ||
      !/^[a-f0-9-]{36}$/.test(data.id) ||
      data.message?.protocol !== 1 ||
      !event.ports[0]
    )
      return;
    const port = event.ports[0];
    try {
      const response = await chrome.runtime.sendMessage({
        channel: "mousefy-web",
        message: data.message,
      });
      port.postMessage(response);
    } catch {
      port.postMessage({ ok: false, error: "A extensão não respondeu. Recarregue a página." });
    } finally {
      port.close();
    }
  });
})();
