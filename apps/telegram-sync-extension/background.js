const telegramWeb = "https://web.telegram.org/";

async function openTelegram(tab) {
  // open() needs the toolbar click gesture before an asynchronous tab lookup.
  await chrome.sidePanel.open({ windowId: tab.windowId });
  if (tab.url?.startsWith(telegramWeb)) return;
  const [existing] = await chrome.tabs.query({ windowId: tab.windowId, url: telegramWeb + "*" });
  if (existing) await chrome.tabs.update(existing.id, { active: true });
  else await chrome.tabs.create({ windowId: tab.windowId, url: telegramWeb });
}

chrome.action.onClicked.addListener((tab) => {
  void openTelegram(tab).catch(() => console.warn("Não foi possível abrir o painel do Telegram Sync."));
});
