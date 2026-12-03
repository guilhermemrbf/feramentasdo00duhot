// Pin verified packages: unrelated tool releases must not change a download.
const releases = "https://github.com/guilhermemrbf/feramentasdo00duhot/releases";

function packageDownload(tag: string, filename: string) {
  return {
    url: `${releases}/download/${tag}/${filename}`,
    release: `${releases}/tag/${tag}`,
  };
}

export const downloads = {
  fazendaDeCelulares: {
    version: "0.7.0",
    ...packageDownload(
      "fazenda-de-celulares-v0.7.0",
      "Fazenda-de-Celulares-0.7.0-Setup-Windows-x64.exe",
    ),
  },
  mouseHotDownloader: {
    version: "3.0.8",
  },
  telegramDownloader: { version: "1.0.0" },
  telegramSync: {
    version: "0.10.0",
    ...packageDownload("telegram-sync-desktop-v0.10.0", "TelegramSync-Windows.zip"),
  },
  hotProfiles: {
    integrity: "/hot-profiles-SHA256SUMS.txt",
  },
  hotProfilesDesktop: {
    version: "0.3.1",
    ...packageDownload("hot-profiles-desktop-5-1", "HotProfiles-0.3.1-x64.exe"),
    portable: `${releases}/download/hot-profiles-desktop-5-1/HotProfiles-0.3.1-x64.zip`,
  },
} as const;
