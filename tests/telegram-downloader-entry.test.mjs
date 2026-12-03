import { test } from "node:test";
import assert from "node:assert/strict";
import { findTool, searchTools } from "../src/lib/tool-catalog.ts";
import { downloads } from "../src/lib/downloads.ts";

test("o downloader do Telegram tem sua própria página e mantém o Telegram Sync no catálogo", () => {
  assert.equal(findTool("/telegram-downloader").name, "Mousefy Telegram Downloader");
  assert.equal(findTool("/telegram-sync").name, "Telegram Sync");
  assert.ok(searchTools("Telegram Downloader").some(({ id }) => id === "telegramDownloader"));
  assert.equal(downloads.telegramDownloader.version, "1.0.0");
});
