"""Run with python tests/tiktok-pilot-browser.py (Playwright Chromium and ffmpeg required)."""

from datetime import datetime, timezone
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
  "@/components/AppShell": 'import {createElement as h} from "react"; export const AppShell = ({children,workspaceNavigation}) => h("div",null,h("aside",null,workspaceNavigation(()=>{})),children);',
  "@/lib/api/tiktok-drive.functions": 'export const importTikTokDrive = async ({data}) => { if (data.workspaceId !== "workspace" || !["profile","another"].includes(data.accountId) || !data.folderUrl.includes("drive.google.com")) throw Error(); if (data.action === "prepare") return {email:"drive@example.test",marker:"mousefy-proof-" + data.accountId}; window.fixtureImportedAccounts ||= {}; window.fixtureImportedAccounts[data.accountId] = true; return {imported:1,skipped:0}; };',
  "@/lib/api/youtube-drive.functions": 'export { importTikTokDrive as importYouTubeDrive } from "@/lib/api/tiktok-drive.functions";',
  "@tanstack/react-router": 'export const Link = ({children})=>children; export const createFileRoute = () => options => ({...options, useSearch: () => options.validateSearch(Object.fromEntries(new URLSearchParams(location.search)))});',
  "@/hooks/useTikTokPilot": 'export const useTikTokPilot = () => new URLSearchParams(location.search).has("blocked") ? "blocked" : "allowed";',
  "@/components/access/PlatformAccessProvider": 'export const usePlatformAccess = () => ({user: {id: "owner"}});',
  "@/components/postkit/WorkspaceGate": 'export const WorkspaceGate = ({children}) => children({id: "workspace", name: "Operação de teste", owner_id: "owner"}, null);',
  "@/integrations/supabase/client": 'export const supabase = {auth: {getSession: async () => ({data:{session:{user:{id:"owner"}, access_token:"fixture"}}})}};',
  "@/lib/api/social-oauth.functions": 'export const disconnectSocialConnection = async () => ({success:true}); export const listSocialConnections = async () => ({configured:{tiktok:true}, accounts:location.search.includes("connect") ? [] : [{id:"profile", provider:"tiktok", displayName:"Teste", username:"@teste", status:"active"}, ...(location.search.includes("multiple") ? [{id:"another", provider:"tiktok", displayName:"Segundo perfil", status:"active"}] : [])]});',
  "@/lib/api/social-queue.functions": `
    let saved = [];
    export const cancelSocialPost = async ({data}) => {
      if (!data.id.startsWith("job-") || data.provider !== "tiktok") throw Error();
      saved = saved.filter((job) => job.id !== data.id);
      return {success:true};
    };
    export const getTikTokOptions = async () => ({creator:{creatorUsername:"teste",creatorNickname:"Conta de teste",commentsDisabled:false,duetDisabled:true,stitchDisabled:true,privacyLevels:["SELF_ONLY"], maxVideoDurationSeconds:30}});
    export const cancelSocialAccountQueue = async () => ({cancelledCount:0});
    export const previewSocialMedia = async ({data}) => { if (!data.accountId || !data.mediaAssetId) throw Error("missing account scope"); return {url:"/video.mp4"}; };
    export const listSocialQueue = async ({data}) => {
      const accountId = data.accountId;
      const media = !accountId ? [] : accountId === "another"
        ? [...(window.fixtureImportedAccounts?.another ? [{id:"imported-another",name:"Vídeo importado do segundo perfil",folderId:"folder-zeta"}] : []), {id:"video-another",name:"Vídeo do segundo perfil",folderId:"folder-zeta"}]
        : [...(window.fixtureImportedAccounts?.profile ? [{id:"imported",name:"Vídeo recém importado",folderId:"folder-alpha"}] : []), ...Array.from({length:628}, (_,i) => ({id:"asset-" + i,name:"Gravação " + (i + 1),folderId:"folder-alpha"})), {id:"video",name:"Vídeo de teste",folderId:"folder-beta"}];
      return {publishingEnabled:true, media, jobs:location.search.includes("blocked-job") ? [{id:"failed", accountId:"profile", mediaAssetId:"video", state:"blocked", publishAt:"2099-01-01", title:"Vídeo bloqueado", reason:"unaudited_client_can_only_post_to_private_accounts"}] : saved};
    };
    export const scheduleSocialPost = async ({data}) => {
      const result = await fetch("/fixture/schedule", {method:"POST",body:JSON.stringify(data)});
      if (!result.ok) return {error:"Fila indisponível. Tente novamente."};
      const id = "job-" + data.mediaAssetId;
      saved.push({id,accountId:data.accountId,mediaAssetId:data.mediaAssetId,state:"queued",publishAt:data.publishAt,title:data.settings.title});
      return {id};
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
      builder.onLoad({filter:/./,namespace:"fixture"}, ({path:id}) => ({contents:stub[id],resolveDir:process.cwd()}));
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
    page = browser.new_page(viewport={"width": width, "height": 900}, timezone_id="UTC")
    page.clock.set_fixed_time(datetime(2099, 12, 30, tzinfo=timezone.utc))
    payloads = []

    def save(route):
        payloads.append(json.loads(route.request.post_data))
        route.fulfill(status=503 if len(payloads) == 1 else 200)

    page.on("dialog", lambda dialog: dialog.accept())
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
    expect(page.get_by_text("O TikTok está indisponível", exact=False)).to_be_visible()
    expect(page.get_by_role("button", name="Conectar TikTok")).to_have_count(0)

    page.goto("http://localhost:4173/piloto-tiktok?connect=yes&social_oauth=error&reason=denied", wait_until="networkidle")
    expect(page.get_by_role("alert")).to_have_text("Autorização cancelada no TikTok.")
    page.get_by_role("button", name="Conectar TikTok").press("Enter")
    page.wait_for_url("https://www.tiktok.com/v2/auth/authorize/?fixture=yes")

    page.goto("http://localhost:4173/piloto-tiktok", wait_until="networkidle")
    nav = page.get_by_role("navigation", name="Seções do Automatic Post TikTok")
    expect(page.locator("aside .workspace-sidebar-subnav.automatic-subnav button")).to_have_count(10)
    expect(nav.get_by_role("button", name="Visão geral")).to_have_attribute("aria-current", "page")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    for label, heading, level in (("Contas conectadas", "Contas", 2), ("Fila de publicação", "Fila de publicação", 1), ("Biblioteca", "Biblioteca", 2)):
        nav.get_by_role("button", name=label, exact=True).press("Enter")
        expect(page.get_by_role("heading", name=heading, level=level, exact=True)).to_be_focused()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    schedule = nav.get_by_role("button", name="Agendar vídeo", exact=True)
    if width < 1024:
        page.get_by_role("combobox", name="Seções do TikTok").select_option("schedule")
    else:
        schedule.press("Enter")
    expect(page.get_by_role("heading", name="Escolher vídeos", exact=True)).to_be_focused()
    steps = page.get_by_role("list", name="Etapas da programação")
    expect(steps.get_by_role("listitem")).to_have_count(4)
    expect(steps.locator('[aria-current="step"]')).to_have_text("1. Escolher vídeos")
    expect(page.get_by_role("region", name="Planejar publicações")).not_to_be_visible()
    expect(page.get_by_role("combobox", name="Perfil do TikTok", exact=True)).to_have_text("Teste")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    videos = page.get_by_role("list", name="Vídeos da biblioteca")
    expect(videos.get_by_role("listitem")).to_have_count(24)
    expect(page.get_by_text("629 vídeos · 0 selecionados")).to_be_visible()
    page.get_by_role("button", name="Assistir ao vídeo original · Gravação 1", exact=True).press("Enter")
    expect(videos.get_by_label("Gravação 1", exact=True)).to_be_visible()
    page.get_by_role("button", name="Fechar vídeo", exact=True).press("Enter")
    expect(videos.get_by_label("Gravação 1", exact=True)).to_have_count(0)
    page.get_by_role("button", name="Próxima página").press("Enter")
    expect(videos.get_by_text("Gravação 25", exact=True)).to_be_visible()
    page.get_by_role("button", name="Página anterior").press("Enter")
    expect(videos.get_by_text("Gravação 1", exact=True)).to_be_visible()
    search = page.get_by_role("searchbox", name="Buscar vídeos pelo nome")
    page.get_by_role("checkbox", name="Selecionar Gravação 1", exact=True).press("Space")
    search.fill("termo inexistente")
    expect(page.get_by_text("Nenhum vídeo encontrado com esse nome.")).to_be_visible()
    search.fill("VIDEO DE TESTE")
    expect(videos.get_by_role("listitem")).to_have_count(1)
    page.get_by_role("checkbox", name="Selecionar Vídeo de teste").press("Space")
    page.get_by_role("button", name="Próximo: legenda e capa").press("Enter")
    expect(page.get_by_role("heading", name="Agendar vídeo privado")).to_be_focused()
    expect(steps.locator('[aria-current="step"]')).to_have_text("2. Legenda e capa")
    page.get_by_role("button", name="Alterar seleção", exact=True).press("Enter")
    expect(page.get_by_role("heading", name="Escolher vídeos", exact=True)).to_be_focused()
    expect(page.get_by_role("checkbox", name="Selecionar Vídeo de teste")).to_be_checked()
    expect(page.get_by_text("1 vídeo · 2 selecionados")).to_be_visible()
    page.get_by_role("button", name="Próximo: legenda e capa").press("Enter")
    planner = page.get_by_role("region", name="Planejar publicações")
    expect(page.get_by_role("combobox", name="Perfil do TikTok", exact=True)).to_have_text("Teste")
    planner.get_by_placeholder("Ex.: Veja como montar um look para o dia a dia.").fill("Legenda em lote")
    planner.get_by_placeholder("Ex.: #moda, #lookdodia").fill("#demo")
    page.get_by_role("button", name="Próximo: dias e horários", exact=True).press("Enter")
    expect(steps.locator('[aria-current="step"]')).to_have_text("3. Dias e horários")
    expect(planner.get_by_text("Vídeo de teste", exact=True)).to_be_visible()
    page.get_by_role("button", name="Amanhã", exact=True).press("Enter")
    page.get_by_label("Horário de publicação do vídeo 1", exact=True).fill("15:00")
    planner.get_by_role("combobox", name="Quantos vídeos por dia?").click()
    page.get_by_role("option", name="2 vídeos por dia", exact=True).click()
    page.get_by_label("Horário de publicação do vídeo 1", exact=True).fill("15:00")
    page.get_by_label("Horário de publicação do vídeo 2", exact=True).fill("15:00")
    apply = planner.get_by_role("button", name="Aplicar horários")
    expect(apply).to_be_disabled()
    planner.get_by_role("combobox", name="Quantos vídeos por dia?").click()
    page.get_by_role("option", name="1 vídeo por dia", exact=True).click()
    page.get_by_label("Horário de publicação do vídeo 1", exact=True).fill("15:00")
    repeats = planner.get_by_role("spinbutton", name="Repetir a sequência")
    repeats.fill("2")
    expect(planner.get_by_text("Vídeo de teste", exact=True)).to_have_count(2)
    expect(planner.get_by_text("03/01/2100 · 15:00", exact=True)).to_be_visible()
    repeats.fill("0")
    expect(apply).to_be_disabled()
    repeats.fill("1")
    planner.screenshot(path=str(Path(__import__("tempfile").gettempdir()) / f"mousefy-tiktok-{width}.png"))
    expect(planner.get_by_text("31/12/2099 · 15:00", exact=True)).to_be_visible()
    expect(planner.get_by_text("01/01/2100 · 15:00", exact=True)).to_be_visible()
    apply.press("Enter")
    expect(page.get_by_role("heading", name="Revisão de Gravação 1", exact=True)).to_be_focused()
    expect(planner).not_to_be_visible()
    expect(steps.locator('[aria-current="step"]')).to_have_text("4. Revisar e agendar")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    page.wait_for_function("document.querySelector('video')?.readyState >= 1")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    expect(page.get_by_text("Conta de teste · @teste", exact=True)).to_be_visible()
    expect(page.locator('textarea[name="caption"]')).to_have_value("Legenda em lote")
    expect(page.get_by_role("textbox", name="Hashtags (opcional)", exact=True)).to_have_value("#demo")
    privacy = page.get_by_label("Visibilidade no TikTok")
    expect(privacy).to_have_value("")
    expect(privacy.locator("option[value=PUBLIC_TO_EVERYONE]")).to_be_disabled()
    expect(page.get_by_role("checkbox", name="Permitir Dueto", exact=False)).to_be_disabled()
    expect(page.get_by_role("checkbox", name="Permitir Costura", exact=False)).to_be_disabled()
    page.get_by_role("checkbox", name="Permitir comentários").press("Space")
    page.get_by_role("checkbox", name="Divulgar conteúdo comercial").press("Space")
    page.get_by_role("checkbox", name="Parceria paga com outra marca").press("Space")
    expect(privacy.locator("option[value=SELF_ONLY]")).to_be_disabled()
    expect(page.get_by_role("alert")).to_contain_text("parceria paga")
    page.get_by_role("checkbox", name="Parceria paga com outra marca").press("Space")
    page.get_by_role("checkbox", name="Minha marca").press("Space")
    privacy.select_option("SELF_ONLY")
    expect(page.get_by_role("checkbox", name="Parceria paga com outra marca")).to_be_disabled()
    page.locator("video").evaluate("(video) => { video.muted = true; return video.play(); }")
    page.wait_for_function("document.querySelector('video').currentTime >= 0.25")
    page.locator("video").evaluate("(video) => video.pause()")
    page.get_by_role("button", name="Usar quadro atual").press("Enter")
    cover_time = page.get_by_text("Quadro em ", exact=False)
    expect(cover_time).to_be_visible()
    cover = page.get_by_role("img", name="Prévia da capa escolhida")
    expect(cover).to_be_visible()
    assert cover.evaluate("(canvas) => canvas.width === 96 && canvas.height === 160")
    captured = int(float(cover_time.inner_text().removeprefix("Quadro em ").removesuffix(" s").replace(",", ".")) * 1000)
    submit = page.get_by_role("button", name="Confirmar agendamento privado")
    expect(submit).to_be_disabled()
    page.get_by_role("checkbox", name="Concordo com", exact=False).press("Space")
    consent = page.get_by_role("checkbox", name="Revisei o vídeo", exact=False)
    consent.press("Space")
    expect(submit).to_be_enabled()
    page.locator('textarea[name="caption"]').fill("Legenda editada")
    expect(consent).not_to_be_checked()
    consent.press("Space")
    page.get_by_role("textbox", name="Hashtags (opcional)", exact=True).fill("#editada, teste")
    expect(consent).not_to_be_checked()
    expect(submit).to_be_disabled()
    consent.press("Space")
    submit.press("Enter")
    expect(page.get_by_role("alert")).to_have_text("Fila indisponível. Tente novamente.")
    submit.press("Enter")
    expect(page.get_by_text("Vídeo privado agendado para", exact=False)).to_be_visible()
    expect(nav.get_by_role("button", name="Agendar vídeo", exact=True)).to_have_attribute("aria-current", "page")
    assert len(payloads) == 2
    assert payloads[-1]["mediaAssetId"] == "asset-0"
    assert payloads[-1]["settings"]["title"] == "Legenda editada\n\n#editada #teste"
    assert payloads[-1]["publishAt"] == "2099-12-31T15:00:00.000Z"
    assert payloads[-1]["accountId"] == "profile"
    assert payloads[-1]["settings"]["privacyLevel"] == "SELF_ONLY"
    assert payloads[-1]["settings"]["acceptedMusicUsage"] is True
    assert payloads[-1]["approved"] is True
    assert payloads[-1]["settings"]["videoCoverTimestampMs"] == captured
    assert 250 <= captured < 1000
    assert payloads[-1]["settings"]["allowComments"] is True
    assert payloads[-1]["settings"]["allowDuet"] is False
    assert payloads[-1]["settings"]["brandOrganic"] is True

    expect(page.get_by_role("heading", name="Revisão de Vídeo de teste", exact=True)).to_be_focused()
    expect(page.get_by_label("Data e horário de Vídeo de teste")).to_have_value("2100-01-01T15:00")
    page.wait_for_function("document.querySelector('video')?.readyState >= 1")
    expect(privacy).to_have_value("")
    expect(cover).not_to_be_visible()
    expect(page.get_by_role("textbox", name="Hashtags (opcional)", exact=True)).to_have_value("#demo")
    expect(consent).not_to_be_checked()
    expect(submit).to_be_disabled()
    privacy.select_option("SELF_ONLY")
    page.get_by_role("checkbox", name="Concordo com", exact=False).press("Space")
    consent.press("Space")
    submit.press("Enter")
    expect(nav.get_by_role("button", name="Fila de publicação", exact=True)).to_have_attribute("aria-current", "page")
    expect(page.get_by_role("listitem").get_by_text("Legenda editada #editada #teste", exact=True)).to_be_visible()
    expect(page.get_by_role("listitem").get_by_text("Legenda em lote #demo", exact=True)).to_be_visible()
    assert len(payloads) == 3
    assert payloads[-1]["mediaAssetId"] == "video"
    assert payloads[-1]["publishAt"] == "2100-01-01T15:00:00.000Z"
    page.get_by_role("button", name="Cancelar", exact=True).first.click()
    expect(page.get_by_role("button", name="Cancelar", exact=True)).to_have_count(1)
    page.get_by_role("button", name="Cancelar", exact=True).click()
    expect(page.get_by_text("Agendamento cancelado.")).to_be_visible()
    expect(page.get_by_text("Nenhum vídeo na fila.")).to_be_visible()
    expect(page.get_by_text("Vídeo privado agendado para", exact=False)).not_to_be_visible()
    page.goto("http://localhost:4173/piloto-tiktok?multiple=yes", wait_until="networkidle")
    schedule.press("Enter")
    videos = page.get_by_role("list", name="Vídeos da biblioteca")
    expect(page.get_by_text("Selecione um perfil para ver ou importar os vídeos da biblioteca dele.")).to_be_visible()
    expect(videos.get_by_role("listitem")).to_have_count(0)
    expect(page.get_by_text("Google Drive para vídeos do TikTok", exact=True)).to_have_count(0)
    schedule_account = page.get_by_role("combobox", name="Perfil do TikTok", exact=True)
    schedule_account.click()
    page.get_by_role("option", name="Segundo perfil", exact=True).click()
    expect(videos.get_by_role("listitem")).to_have_count(1)
    page.get_by_role("checkbox", name="Selecionar Vídeo do segundo perfil").press("Space")
    schedule_account.click()
    page.get_by_role("option", name="Teste", exact=True).click()
    expect(videos.get_by_text("Vídeo do segundo perfil", exact=True)).to_have_count(0)
    expect(page.get_by_text("629 vídeos · 0 selecionados")).to_be_visible()
    library_account = page.get_by_role("combobox", name="Perfil da biblioteca", exact=True)
    nav.get_by_role("button", name="Legendas e hashtags", exact=True).press("Enter")
    caption_pref = page.locator("textarea").first
    caption_pref.fill("Padrão somente do primeiro perfil")
    page.get_by_role("button", name="Salvar padrão", exact=True).press("Enter")
    expect(page.get_by_text("Preferências salvas para o próximo planejamento.", exact=True)).to_be_visible()
    nav.get_by_role("button", name="Biblioteca", exact=True).press("Enter")
    page.get_by_text("Google Drive para vídeos do TikTok", exact=True).click()
    page.get_by_label("Pasta do Google Drive").fill("https://drive.google.com/drive/folders/fixture")
    page.get_by_role("button", name="Preparar importação").press("Enter")
    expect(page.get_by_text("mousefy-proof-profile", exact=True)).to_be_visible()
    page.get_by_role("button", name="Importar vídeos").press("Enter")
    expect(page.get_by_text("1 vídeo(s) na biblioteca.")).to_be_visible()
    page.get_by_role("searchbox", name="Buscar vídeos pelo nome").fill("recem importado")
    expect(page.get_by_text("Vídeo recém importado", exact=True)).to_be_visible()
    page.get_by_role("searchbox", name="Buscar vídeos pelo nome").fill("")
    folder_filter = page.get_by_role("combobox", name="Filtrar biblioteca por pasta", exact=True)
    folder_filter.select_option("folder-beta")
    expect(page.get_by_text("1 vídeo · 0 selecionados")).to_be_visible()
    expect(page.get_by_text("Vídeo de teste", exact=True)).to_be_visible()
    sort_order = page.get_by_role("combobox", name="Ordenar vídeos da biblioteca", exact=True)
    sort_order.select_option("name-desc")
    expect(page.get_by_text("Vídeo de teste", exact=True)).to_be_visible()
    folder_filter.select_option("")
    search = page.get_by_role("searchbox", name="Buscar vídeos pelo nome")
    search.fill("Gravação")
    sort_order.select_option("name-asc")
    first_video = page.get_by_role("list", name="Vídeos da biblioteca").get_by_role("listitem").first.locator("strong")
    expect(first_video).to_have_text("Gravação 1")
    sort_order.select_option("name-desc")
    expect(first_video).to_have_text("Gravação 628")
    sort_order.select_option("name-asc")
    search.fill("vídeo de teste")
    page.get_by_role("checkbox", name="Selecionar Vídeo de teste", exact=True).press("Space")
    expect(page.get_by_text("1 vídeo · 1 selecionado")).to_be_visible()
    page.get_by_role("button", name="Selecionar todos os resultados", exact=True).press("Enter")
    expect(page.get_by_text("1 vídeo · 1 selecionado")).to_be_visible()
    library_account.click()
    page.get_by_role("option", name="Segundo perfil", exact=True).click()
    expect(page.get_by_text("Vídeo do segundo perfil", exact=True)).to_be_visible()
    expect(page.get_by_text("Vídeo recém importado", exact=True)).to_have_count(0)
    expect(page.get_by_role("combobox", name="Filtrar biblioteca por pasta", exact=True)).to_have_value("")
    expect(page.get_by_role("searchbox", name="Buscar vídeos pelo nome")).to_have_value("")
    nav.get_by_role("button", name="Legendas e hashtags", exact=True).press("Enter")
    expect(page.locator("textarea").first).to_have_value("")
    nav.get_by_role("button", name="Biblioteca", exact=True).press("Enter")
    expect(page.get_by_text("Google Drive para vídeos do TikTok", exact=True)).to_have_count(1)
    expect(page.get_by_text("Vídeo importado do segundo perfil", exact=True)).to_have_count(0)
    expect(page.get_by_text("1 vídeo · 0 selecionados")).to_be_visible()
    page.get_by_text("Google Drive para vídeos do TikTok", exact=True).click()
    page.get_by_label("Pasta do Google Drive").fill("https://drive.google.com/drive/folders/fixture-second")
    page.get_by_role("button", name="Preparar importação").press("Enter")
    expect(page.get_by_text("mousefy-proof-another", exact=True)).to_be_visible()
    page.get_by_role("button", name="Importar vídeos").press("Enter")
    expect(page.get_by_text("Vídeo importado do segundo perfil", exact=True)).to_be_visible()
    expect(page.get_by_text("Vídeo recém importado", exact=True)).to_have_count(0)
    library_account.click()
    page.get_by_role("option", name="Teste", exact=True).click()
    expect(page.get_by_role("combobox", name="Filtrar biblioteca por pasta", exact=True)).to_have_value("")
    expect(page.get_by_role("searchbox", name="Buscar vídeos pelo nome")).to_have_value("")
    expect(page.get_by_text("Vídeo importado do segundo perfil", exact=True)).to_have_count(0)
    page.get_by_role("searchbox", name="Buscar vídeos pelo nome").fill("recem importado")
    expect(page.get_by_text("Vídeo recém importado", exact=True)).to_be_visible()
    nav.get_by_role("button", name="Legendas e hashtags", exact=True).press("Enter")
    expect(page.locator("textarea").first).to_have_value("Padrão somente do primeiro perfil")
    nav.get_by_role("button", name="Biblioteca", exact=True).press("Enter")
    page.get_by_role("searchbox", name="Buscar vídeos pelo nome").fill("recem importado")
    page.get_by_role("checkbox", name="Selecionar Vídeo recém importado").press("Space")
    page.get_by_role("button", name="Próximo: legenda e capa").press("Enter")
    expect(page.get_by_role("combobox", name="Perfil do TikTok", exact=True)).to_have_text("Teste")
    page.get_by_role("button", name="Próximo: dias e horários", exact=True).press("Enter")
    page.get_by_role("button", name="Aplicar horários", exact=True).press("Enter")
    expect(page.get_by_role("heading", name="Revisão de Vídeo recém importado", exact=True)).to_be_focused()
    page.goto("http://localhost:4173/piloto-tiktok?blocked-job=yes", wait_until="networkidle")
    nav.get_by_role("button", name="Histórico", exact=True).press("Enter")
    expect(page.get_by_text("O TikTok exige uma conta privada", exact=False)).to_be_visible()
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
