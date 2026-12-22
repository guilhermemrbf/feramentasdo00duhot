import connector from "./tool-packages/hot-profiles-connector.zip?url&inline";
import downloader from "./tool-packages/Mousefy-Downloader-3.0.8.zip?url&inline";

import downloaderFirefox from "./tool-packages/mouse-hot-downloader-firefox.zip?url&inline";
import connectFirefox from "./tool-packages/mousefy-connect-firefox-0.4.16.zip?url&inline";
import telegramFirefox from "./tool-packages/telegram-downloader-extension-firefox.zip?url&inline";
import telegramChrome from "./tool-packages/telegram-downloader-extension-chromium.zip?url&inline";

const packages = {
  downloaderFirefox: { archive: downloaderFirefox, filename: "mouse-hot-downloader-firefox.zip" },
  connectFirefox: { archive: connectFirefox, filename: "mousefy-connect-firefox-0.4.16.zip" },
  telegramFirefox: {
    archive: telegramFirefox,
    filename: "telegram-downloader-extension-firefox.zip",
  },
  telegramChrome: {
    archive: telegramChrome,
    filename: "telegram-downloader-extension-chromium.zip",
  },

  connector: { archive: connector, filename: "hot-profiles-connector.zip" },
  downloader: { archive: downloader, filename: "Mousefy-Downloader-3.0.8.zip" },
};

export function toolPackageResponse(tool: keyof typeof packages) {
  const { archive, filename } = packages[tool];
  const body = Buffer.from(archive.slice(archive.indexOf(",") + 1), "base64");
  return new Response(body, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
