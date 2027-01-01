"""Run with python tests/social-activity-browser.py using Chrome and Playwright."""
from pathlib import Path
import subprocess

from playwright.sync_api import expect, sync_playwright

BUILD = r"""
import { build } from "esbuild";
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import { createRoot } from "react-dom/client";
      import { SocialActivity } from "./src/components/postkit/SocialVideo";
      import { TikTokOverview } from "./src/components/postkit/TikTokOverview";
      const accounts = [
        { id: "first", displayName: "Canal A", status: "connected" },
        { id: "second", displayName: "Canal B", status: "connected" },
      ];
      const common = { accountId: "first", publishAt: "2026-12-30T15:00:00Z" };
      const jobs = [
        { ...common, id: "a", mediaAssetId: "a", title: "Órbita", state: "published", views: 42, likes: 0, comments: null,
          videoUrl: "https://www.youtube.com/shorts/example" },
        { ...common, id: "b", mediaAssetId: "b", title: "Ilustração", state: "published", views: null },
        { ...common, id: "c", mediaAssetId: "c", accountId: "second", title: "Paisagem", state: "published",
          publishAt: "2026-12-20T15:00:00Z", views: 0, likes: 0, comments: 0 },
        { ...common, id: "d", mediaAssetId: "d", title: "Áudio", state: "blocked", reason: "policy" },
      ];
      if (window.view === "queue") jobs.push({...common,id:"q",mediaAssetId:"q",title:"Pendente",state:"queued"});
      createRoot(document.querySelector("main")).render(
        window.view === "overview" ?
          <TikTokOverview connected={2} jobs={jobs} provider="youtube" /> :
          <SocialActivity workspaceId="fixture" provider="youtube" section={window.view} accounts={accounts}
            media={[]} jobs={jobs} refresh={() => {}} cancel={() => {}} busy={false}
            reasons={{ policy: "A publicação foi recusada." }} />
      );
    `,
  },
  bundle: true, write: false, jsx: "automatic",
  plugins: [{
    name: "fixture",
    setup(builder) {
      builder.onResolve({ filter: /social-queue\.functions/ }, ({ path }) => ({ path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export const cancelSocialAccountQueue = async ({data}) => { window.cancelData = data;return {cancelledCount:1} }; export const previewSocialMedia = async () => ({});" }));
    },
  }],
});
console.log(outputFiles[0].text);
"""

def open_view(page, code, section):
    page.set_content("<main></main>")
    page.evaluate("(section) => {window.view = section}", section)
    page.add_script_tag(content=code)

root = Path(__file__).resolve().parents[1]
code = subprocess.run(["node", "--input-type=module", "-"], input=BUILD, cwd=root,
                      text=True, encoding="utf-8", capture_output=True, check=True).stdout
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="chrome")
    page = browser.new_page(viewport={"width": 390, "height": 850}, timezone_id="America/Sao_Paulo")
    open_view(page, code, "history")
    expect(page.get_by_text("4 publicações", exact=True)).to_be_visible(timeout=5000)
    page.get_by_role("searchbox", name="Buscar vídeo").fill("orbita")
    expect(page.get_by_text("1 publicação", exact=True)).to_be_visible()
    expect(page.get_by_role("link", name="Abrir no YouTube")).to_have_attribute("href", "https://www.youtube.com/shorts/example")
    expect(page.get_by_text("Curtidas · 0", exact=True)).to_be_visible()
    expect(page.get_by_text("Comentários · 0", exact=True)).to_have_count(0)
    page.get_by_role("button", name="Limpar filtros").click()
    page.get_by_role("combobox", name="Filtrar por estado").click()
    page.get_by_role("option", name="Bloqueado", exact=True).click()
    expect(page.get_by_text("A publicação foi recusada.")).to_be_visible()
    expect(page.get_by_text("Órbita", exact=True)).to_have_count(0)
    page.get_by_role("button", name="Limpar filtros").click()
    page.get_by_role("combobox", name="Filtrar por período").click()
    page.get_by_role("option", name="Escolher datas").click()
    page.get_by_label("Data inicial").fill("2026-12-25")
    page.get_by_label("Data final").fill("2026-12-27")
    expect(page.get_by_text("Nenhum vídeo com esses filtros.")).to_be_visible()
    page.close()
    page = browser.new_page(timezone_id="America/Sao_Paulo")
    open_view(page, code, "results")
    cards = page.get_by_role("article")
    expect(cards.nth(0).locator("dd").nth(0)).to_have_text("—")
    expect(cards.nth(1).locator("dd").nth(0)).to_have_text("0")
    page.close()
    page = browser.new_page(timezone_id="America/Sao_Paulo")
    from datetime import datetime, timezone
    page.clock.set_fixed_time(datetime(2026, 12, 30, 16, tzinfo=timezone.utc))
    open_view(page, code, "overview")
    expect(page.get_by_role("heading", name="Visualizações de vídeos").locator("../..")).to_contain_text("—")
    expect(page.get_by_text("2", exact=True).first).to_be_visible()
    expect(page.get_by_role("button", name="7 dias")).to_be_visible()
    page.close()
    page = browser.new_page()
    open_view(page, code, "queue")
    clear = page.get_by_role("button", name="Cancelar fila da conta")
    expect(clear).to_be_disabled()
    page.get_by_role("combobox", name="Filtrar por conta").click()
    page.get_by_role("option", name="Canal A").click()
    page.once("dialog", lambda dialog: dialog.dismiss())
    clear.click()
    assert page.evaluate("window.cancelData") is None
    page.once("dialog", lambda dialog: dialog.accept())
    clear.click()
    expect(page.get_by_text("Canal A · 1 agendamento(s) cancelado(s).", exact=True)).to_be_visible()
    assert page.evaluate("window.cancelData") == dict(accountId="first",workspaceId="fixture",provider="youtube")
    browser.close()
    print("Filtros, links e métricas de atividade verificados.")
