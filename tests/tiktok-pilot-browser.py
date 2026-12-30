"""Run with python tests/tiktok-pilot-browser.py (Playwright Chromium and ffmpeg required)."""

import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright


BUILD = r"""
import { build } from "esbuild";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
const stub = {
  "@tanstack/react-router": 'export const createFileRoute = () => options => ({...options, useSearch: () => options.validateSearch(Object.fromEntries(new URLSearchParams(location.search)))});',
  "@/hooks/useTikTokPilot": 'export const useTikTokPilot = () => location.search.includes("blocked") ? "blocked" : "allowed";',
  "@/components/access/PlatformAccessProvider": 'export const usePlatformAccess = () => ({user: {id: "owner"}});',
  "@/components/postkit/WorkspaceGate": 'export const WorkspaceGate = ({children}) => children({id: "workspace", name: "Operação de teste", owner_id: "owner"}, null);',
  "@/integrations/supabase/client": 'export const supabase = {auth: {getSession: async () => ({data:{session:{user:{id:"owner"}, access_token:"fixture"}}})}};',
  "@/lib/api/social-oauth.functions": 'export const listSocialConnections = async () => ({configured:{tiktok:true}, accounts:location.search.includes("connect") ? [] : [{id:"profile", provider:"tiktok", displayName:"Teste", username:"@teste", status:"active"}, ...(location.search.includes("multiple") ? [{id:"another", provider:"tiktok", displayName:"Segundo perfil", status:"active"}] : [])]});',
  "@/lib/api/social-queue.functions": `
    let saved;
    export const cancelSocialPost = async ({data}) => {
      if (data.id !== "job" || data.provider !== "tiktok") throw Error();
      saved = undefined;
      return {success:true};
    };
    export const getTikTokOptions = async () => ({creator:{creatorUsername:"teste", privacyLevels:["SELF_ONLY"], maxVideoDurationSeconds:30}});
    export const previewSocialMedia = async () => ({url:"/video.mp4"});
    export const listSocialQueue = async () => ({publishingEnabled:true, media:[...Array.from({length:628}, (_,i) => ({id:"asset-" + i,name:"Gravação " + (i + 1)})), {id:"video",name:"Vídeo de teste"}], jobs:saved ? [{id:"job", accountId:"profile", mediaAssetId:"video", state:"queued", publishAt:saved.publishAt, title:saved.settings.title}] : []});
    export const scheduleSocialPost = async ({data}) => {
      const result = await fetch("/fixture/schedule", {method:"POST",body:JSON.stringify(data)});
      if (!result.ok) return {error:"Fila indisponível. Tente novamente."};
      saved = data;
      return {id:"job"};
    };
  `,
};
await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `import { createRoot } from "react-dom/client";
      import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
      import { Route } from "./src/routes/piloto-tiktok";
      const Screen = Route.component;
      createRoot(document.getElementById("app")).render(<QueryClientProvider client={new QueryClient()}><Screen /></QueryClientProvider>);`,
  },
  jsx: "automatic",
  bundle: true,
  outfile: path.join(process.argv[2], "pilot.js"),
  plugins: [{
    name: "pilot-fixtures",
    setup(builder) {
      builder.onResolve({filter:/./}, ({path:id}) =>
        Object.hasOwn(stub,id) ? {path:id,namespace:"fixture"} : undefined);
      builder.onLoad({filter:/./,namespace:"fixture"}, ({path:id}) => ({contents:stub[id]}));
    },
  }],
});
const source = path.resolve("src");
const css = await compile(await readFile(path.join(source, "styles.css"), "utf8"), {
  base: source,
  onDependency() {},
});
const files = new Scanner({sources:[{base:source, pattern:"**/*.{ts,tsx}", negated:false}]}).scan();
await writeFile(path.join(process.argv[2], "pilot.css"), css.build(files));
"""


def test_browser(browser, assets, width):
    page = browser.new_page(viewport={"width": width, "height": 900})
    payloads = []

    def save(route):
        payloads.append(json.loads(route.request.post_data))
        route.fulfill(status=503 if len(payloads) == 1 else 200)

    page.route("http://localhost:4173/fixture/schedule", save)
    page.route("http://localhost:4173/pilot.js", lambda route: route.fulfill(path=assets / "pilot.js", content_type="text/javascript"))
    page.route("http://localhost:4173/pilot.css", lambda route: route.fulfill(path=assets / "pilot.css", content_type="text/css"))
    page.route("http://localhost:4173/video.mp4", lambda route: route.fulfill(path=assets / "video.mp4", content_type="video/mp4"))
    page.route("http://localhost:4173/piloto-tiktok**", lambda route: route.fulfill(
        body='<html lang="pt-BR"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/pilot.css"><div id="app"></div><script src="/pilot.js"></script></html>',
        content_type="text/html",
    ))
    page.route("http://localhost:4173/api/social/tiktok/oauth/pilot/start", lambda route: route.fulfill(
        json={"authorizationUrl": "https://www.tiktok.com/v2/auth/authorize/?fixture=yes"},
    ))
    page.route("https://www.tiktok.com/v2/auth/authorize/**", lambda route: route.fulfill(body="TikTok de teste"))
    page.goto("http://localhost:4173/piloto-tiktok?blocked=yes", wait_until="networkidle")
    expect(page.get_by_text("O piloto está indisponível", exact=False)).to_be_visible()
    expect(page.get_by_role("button", name="Conectar TikTok")).to_have_count(0)

    page.goto("http://localhost:4173/piloto-tiktok?connect=yes&social_oauth=error&reason=denied", wait_until="networkidle")
    expect(page.get_by_role("alert")).to_have_text("Autorização cancelada no TikTok.")
    page.get_by_role("button", name="Conectar TikTok").press("Enter")
    page.wait_for_url("https://www.tiktok.com/v2/auth/authorize/?fixture=yes")

    page.goto("http://localhost:4173/piloto-tiktok", wait_until="networkidle")
    nav = page.get_by_role("navigation", name="Seções do Automatic Post TikTok")
    expect(nav.get_by_role("button", name="Visão geral")).to_have_attribute("aria-current", "page")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    for label, heading in (("Contas", "Contas"), ("Fila", "Fila do piloto"), ("Biblioteca", "Biblioteca")):
        nav.get_by_role("button", name=label, exact=True).press("Enter")
        expect(page.get_by_role("heading", name=heading, exact=True)).to_be_focused()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    videos = page.get_by_role("list", name="Vídeos da biblioteca")
    expect(videos.get_by_role("listitem")).to_have_count(24)
    expect(page.get_by_text("629 vídeos encontrados · Página 1 de 27")).to_be_visible()
    page.get_by_role("button", name="Próxima página").press("Enter")
    expect(page.get_by_text("629 vídeos encontrados · Página 2 de 27")).to_be_visible()
    expect(videos.get_by_text("Gravação 25", exact=True)).to_be_visible()
    page.get_by_role("button", name="Página anterior").press("Enter")
    expect(videos.get_by_text("Gravação 1", exact=True)).to_be_visible()
    search = page.get_by_role("searchbox", name="Buscar vídeo por nome")
    search.fill("termo inexistente")
    expect(page.get_by_text("Nenhum vídeo encontrado.")).to_be_visible()
    search.fill("VIDEO DE TESTE")
    expect(videos.get_by_role("listitem")).to_have_count(1)
    page.get_by_role("button", name="Escolher Vídeo de teste").press("Enter")
    expect(page.get_by_role("heading", name="Agendar vídeo privado")).to_be_focused()
    expect(page.get_by_role("region", name="Agendar vídeo privado").get_by_text("Vídeo de teste", exact=True)).to_be_visible()
    expect(page.get_by_label("Perfil do TikTok", exact=True)).to_have_value("profile")
    page.get_by_role("button", name="Revisar vídeo e perfil").press("Enter")
    page.wait_for_function("document.querySelector('video')?.readyState >= 1")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    expect(page.get_by_text("@teste · Visibilidade Somente eu", exact=True)).to_be_visible()
    page.get_by_label("Data e hora", exact=False).fill("2099-12-31T15:00")
    submit = page.get_by_role("button", name="Confirmar agendamento privado")
    expect(submit).to_be_disabled()
    page.get_by_role("checkbox", name="Concordo com", exact=False).press("Space")
    consent = page.get_by_role("checkbox", name="Revisei o vídeo", exact=False)
    consent.press("Space")
    expect(submit).to_be_enabled()
    page.get_by_label("Legenda (opcional)").fill("Legenda editada")
    expect(consent).not_to_be_checked()
    expect(submit).to_be_disabled()
    consent.press("Space")
    submit.press("Enter")
    expect(page.get_by_role("alert")).to_have_text("Fila indisponível. Tente novamente.")
    submit.press("Enter")
    expect(page.get_by_text("Vídeo privado agendado para", exact=False)).to_be_visible()
    expect(page.get_by_text("Legenda editada", exact=True)).to_be_visible()
    expect(nav.get_by_role("button", name="Fila", exact=True)).to_have_attribute("aria-current", "page")
    assert len(payloads) == 2
    assert payloads[-1]["mediaAssetId"] == "video"
    assert payloads[-1]["accountId"] == "profile"
    assert payloads[-1]["settings"]["privacyLevel"] == "SELF_ONLY"
    assert payloads[-1]["settings"]["acceptedMusicUsage"] is True
    assert payloads[-1]["approved"] is True
    page.get_by_role("button", name="Cancelar agendamento").click()
    expect(page.get_by_text("Agendamento cancelado.")).to_be_visible()
    expect(page.get_by_text("Nenhum vídeo na fila.")).to_be_visible()
    page.goto("http://localhost:4173/piloto-tiktok?multiple=yes", wait_until="networkidle")
    nav.get_by_role("button", name="Biblioteca", exact=True).press("Enter")
    page.get_by_role("searchbox", name="Buscar vídeo por nome").fill("VIDEO DE TESTE")
    page.get_by_role("button", name="Escolher Vídeo de teste").press("Enter")
    expect(page.get_by_label("Perfil do TikTok", exact=True)).to_have_value("")
    expect(page.get_by_role("button", name="Revisar vídeo e perfil")).to_have_count(0)
    page.close()


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    with TemporaryDirectory() as directory:
        assets = Path(directory)
        subprocess.run(["node", "--input-type=module", "-", directory],
                       input=BUILD, text=True, cwd=root, check=True)
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=black:s=96x160:d=1",
                        "-c:v", "libx264", "-pix_fmt", "yuv420p", str(assets / "video.mp4")], check=True)
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(headless=True, channel="chrome")
            for viewport in (390, 1366):
                test_browser(browser, assets, viewport)
                print(f"Fluxo privado verificado em {viewport} px")
            browser.close()
