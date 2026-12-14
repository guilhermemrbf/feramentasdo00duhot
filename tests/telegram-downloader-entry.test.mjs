import { test } from "node:test";
import assert from "node:assert/strict";
import { findTool, searchTools } from "../src/lib/tool-catalog.ts";
import { downloads } from "../src/lib/downloads.ts";

test("retira o Telegram Downloader sem afetar o Sync e o Downloader principal", () => {
  assert.equal(findTool("/telegram-downloader"), undefined);
  assert.equal(findTool("/telegram-sync").name, "Telegram Sync");
  assert.equal(findTool("/mouse-hot-downloader").id, "downloader");
  assert.ok(!searchTools("Telegram Downloader").some(({ id }) => id === "telegramDownloader"));
  assert.ok(!Object.hasOwn(downloads, "telegramDownloader"));
});
