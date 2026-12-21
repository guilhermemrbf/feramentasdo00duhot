const origin = "https://business.facebook.com";
const pilotTimeZone = "America/Sao_Paulo";
export const metaPilotHost = `${origin}/*`;
export const metaPilotTimeMismatch = "A Meta mostrou data ou hora diferente do pedido da Mousefy.";
export const metaPilotSubmitUnavailable = "A Meta ainda não liberou o botão de programar.";

export function validateMetaPilot(batch, photos, now = Date.now()) {
  if (batch.items.length > 2) {
    throw new Error("O Connect aceita até duas fotos por lote.");
  }
  if (!photos || Object.keys(photos).length !== batch.items.length) {
    throw new Error("Envie a foto de cada Story do lote.");
  }
  for (const item of batch.items) {
    const data = photos[item.id];
    const expectedMime = /\.png$/i.test(item.mediaName) ? "image/png" : "image/jpeg";
    if (!/\.(png|jpe?g)$/i.test(item.mediaName) || typeof data !== "string" ||
        data.length > 2_800_000 || !data.startsWith(`data:${expectedMime};base64,`)) {
      throw new Error("O piloto aceita fotos PNG ou JPEG de até 2 MB.");
    }
    const minutesAway = (Date.parse(item.scheduledAt) - now) / 60_000;
    if (minutesAway < 20 || minutesAway > 29 * 24 * 60) {
      throw new Error("A Meta exige horário entre 20 minutos e 29 dias de antecedência.");
    }
  }
}

function slotFor(scheduledAt) {
  const date = new Date(scheduledAt);
  const parts = new Intl.DateTimeFormat("pt-BR", {
    timeZone: pilotTimeZone, day: "numeric", month: "long", year: "numeric",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(({ type }) => type !== "literal").map(({ type, value }) => [type, value]));
}

export async function readMetaStoryDestination(windowId, loginTabId) {
  if (!Number.isInteger(windowId)) throw new Error("Abra a Mousefy em uma janela do Chrome.");
  const tab = loginTabId == null
    ? (await chrome.tabs.query({ windowId, url: metaPilotHost }))
      .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0]
    : await chrome.tabs.get(loginTabId).catch(() => null);
  const current = tab?.url ? new URL(tab.url) : null;
  const businessId = current?.searchParams.get("business_id");
  const assetId = current?.searchParams.get("asset_id");
  if (tab?.status !== "complete" || current?.origin !== origin ||
      !["/latest", "/latest/home"].includes(current.pathname.replace(/\/$/, "")) || tab.id == null ||
      !/^\d+$/.test(businessId ?? "") || !/^\d+$/.test(assetId ?? "")) {
    throw new Error("Abra a página inicial do Business Suite, entre na conta desejada e volte para confirmar.");
  }
  const [execution] = await chrome.scripting.executeScript({
    target: { tabId: tab.id }, func: metaStoryPageAction, args: ["read-account"],
  }).catch(() => []);
  if (!execution?.result?.ok || !execution.result.value) {
    throw new Error("A Meta não mostrou um perfil do Instagram. Selecione o perfil na página inicial e tente de novo.");
  }
  const latestTab = await chrome.tabs.get(tab.id).catch(() => null);
  if (latestTab?.url !== tab.url || latestTab.status !== "complete") {
    throw new Error("A página da Meta mudou. Confira a conta e confirme de novo.");
  }
  return { windowId, username: execution.result.value, context: new URLSearchParams({ business_id: businessId, asset_id: assetId }) };
}

// A connected Instagram is the target. Never change the user's active Meta account.
export async function resolveStoryDestination(windowId, requested) {
  const expected = requested?.toLowerCase();
  if (!Number.isInteger(windowId) || !/^[a-z0-9._]{1,30}$/.test(expected ?? ""))
    throw new Error("Selecione uma conta conectada na Mousefy.");
  const tabs = await chrome.tabs.query({windowId, url: metaPilotHost});
  const candidates = await Promise.all(tabs.filter(tab => Number.isInteger(tab.id)).map(tab =>
    readMetaStoryDestination(windowId, tab.id).catch(() => null)));
  const matching = candidates.find(item => item?.username === expected);
  if (matching) return matching;

  const probe = await chrome.tabs.create({windowId, active:false, url:origin + "/latest/home"});
  if (!Number.isInteger(probe.id)) throw new Error("Não foi possível verificar a sessão da Meta.");
  try {
    const deadline = Date.now() + 18000;
    while (Date.now() < deadline) {
      const result = await readMetaStoryDestination(windowId, probe.id).catch(() => null);
      if (result?.username === expected) return result;
      if (result) break;
      const tab = await chrome.tabs.get(probe.id).catch(() => null);
      if (!tab || (tab.status === "complete" && /\/login(?:\/|\?|$)/.test(tab.url ?? ""))) break;
      await new Promise(resolve => setTimeout(resolve, 600));
    }
    throw new Error("A Meta não confirmou @" + expected + ". Confira a sessão desse perfil no navegador e tente novamente. Nenhum envio foi iniciado nesta verificação.");
  } finally {
    await chrome.tabs.remove(probe.id).catch(() => {});
  }
}

export function createMetaStoryAdapter(photos, saveState, sourceTabId, { windowId, username, context }) {
  let tabId;
  let previousRows;
  let prepared;
  async function visit(path) {
    const url = new URL(`${origin}/latest/${path}`);
    url.search = context.toString();
    if (tabId === undefined) tabId = (await chrome.tabs.create({ windowId, url: url.href, active: false })).id;
    else await chrome.tabs.update(tabId, { url: url.href });
    const deadline = Date.now() + 18_000;
    while (Date.now() < deadline) {
      const tab = await chrome.tabs.get(tabId);
      if (tab.status === "complete" && tab.url) {
        const current = new URL(tab.url);
        if (current.origin === url.origin && current.pathname === url.pathname &&
            [...url.searchParams].every(([key, value]) => current.searchParams.get(key) === value)) return;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error("Confira se o Business Suite está conectado no Chrome da Scali.");
  }
  async function step(action, input) {
    const [execution] = await chrome.scripting.executeScript({
      target: { tabId }, func: metaStoryPageAction, args: [action, input],
    });
    if (!execution?.result?.ok) throw new Error(execution?.result?.error || "O Business Suite interrompeu a operação.");
    return execution.result.value;
  }
  return {
    saveState,
    async prepare(item) {
      const slot = slotFor(item.scheduledAt);
      await visit("story_composer");
      await step("check-composer", { username });
      await visit("posts/scheduled_stories");
      previousRows = await step("scheduled", slot);
      if (previousRows !== 0) throw new Error("Já há um Story nesse horário na Meta.");
      await visit("story_composer");
      prepared = { slot, username, title: item.title || "Saiba mais", link: item.link, timeMismatch: metaPilotTimeMismatch, submitUnavailable: metaPilotSubmitUnavailable };
      await step("upload", { ...prepared, photo: photos[item.id], filename: item.mediaName });
      await step("sticker", prepared);
      await step("time", prepared);
      await step("submit-ready", prepared);
    },
    async submit() {
      await step("submit", prepared);
    },
    async verify() {
      for (let attempt = 0; attempt < 3; attempt++) {
        await visit("posts/scheduled_stories");
        const count = await step("verify", prepared.slot);
        if (count === previousRows + 1) return;
        if (count > previousRows + 1) break;
      }
      throw new Error("A Meta ainda não confirmou o horário. Confira a fila antes de reenviar.");
    },
    async close(keepComposer) {
      if (!keepComposer && tabId !== undefined) await chrome.tabs.remove(tabId).catch(() => {});

    },
  };
}

// Executada pelo Chrome na aba da Meta. Usa os controles visíveis do compositor.
export async function metaStoryPageAction(action, input) {
  const visible = (node) => node instanceof HTMLElement && node.getClientRects().length > 0;
  const label = (node) => {
    const refs = node.getAttribute("aria-labelledby")?.split(/\s+/) ?? [];
    return (node.getAttribute("aria-label") || refs.map((id) => document.getElementById(id)?.textContent).join(" ").trim() ||
      node.labels?.[0]?.textContent || node.textContent || "").replace(/[\u200b-\u200f]/g, "").trim();
  };
  const all = (query, root = document) => Array.from(root.querySelectorAll(query)).filter(visible);
  const english = {
    "Programado": "Scheduled", "Programar": "Schedule", "Cancelar": "Cancel",
    "Adicionar foto/vídeo": "Add photo/video", "Editar": "Edit", "Aplicar": "Apply",
    "Mais figurinhas": "More stickers", "Ir para o Instagram": "Go to Instagram",
  };
  const exact = (query, title, root) => all(query, root).filter((node) =>
    label(node) === title || label(node) === english[title]);
  const buttons = (title, root) => exact("button, [role=button]", title, root);
  const enabled = (node) => !node.disabled && node.getAttribute("aria-disabled") !== "true";
  const only = (nodes) => nodes.length === 1 ? nodes[0] : null;
  async function wait(read, message, ms = 9_000) {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      const value = read();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 160));
    }
    throw new Error(message);
  }
  async function press(read, message) {
    const button = await wait(() => {
      const node = read();
      return node && enabled(node) ? node : null;
    }, message);
    button.click();
  }
  function fill(field, value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
    field.blur();
  }
  function assertDestination(username) {
    const selected = only(all("[role=combobox]").filter((node) =>
      /^(?:compartilhar em|share to)(?:$|[\s:,])/i.test(label(node))));
    if (!selected || selected.getAttribute("aria-expanded") === "true") return false;
    const selectedUser = selected.textContent.replace(/[\u200b-\u200f]/g, "").trim().replace(/^@/, "").toLowerCase();
    const platforms = Array.from(selected.querySelectorAll("img, [role=img]")).map((node) =>
      node.getAttribute("alt") || label(node)).filter((name) => /instagram|facebook/i.test(name));
    return selectedUser === username.toLowerCase() && platforms.length === 1 && /^instagram$/i.test(platforms[0]);
  }
  const months = ["janeiro", "fevereiro", "março", "abril", "maio", "junho",
    "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const englishMonths = ["january", "february", "march", "april", "may", "june",
    "july", "august", "september", "october", "november", "december"];
  const englishMonth = (slot) => englishMonths[months.indexOf(slot.month)];
  const dateLabel = (slot) => `${Number(slot.day)} de ${slot.month} de ${slot.year}`;
  const dateIso = (slot) => `${slot.year}-${String(months.indexOf(slot.month) + 1).padStart(2, "0")}-${String(slot.day).padStart(2, "0")}`;
  function readDate(field) {
    const text = field.value.normalize("NFKC").toLowerCase().replace(/[\u200b-\u200f]/g, "")
      .replace(/\s+/g, " ").trim();
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (iso) return { year: iso[1], month: months[Number(iso[2]) - 1], day: iso[3] };
    const numeric = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
    if (numeric) {
      const [, a, b, year] = numeric;
      const hint = field.placeholder.trim().toLowerCase();
      const monthFirst = /^mm\/dd\/yyyy$/.test(hint) ? true :
        /^dd\/mm\/(?:yyyy|aaaa)$/.test(hint) ? false :
        Number(a) > 12 ? false : Number(b) > 12 ? true : null;
      if (monthFirst === null) return null;
      return { year, month: months[Number(monthFirst ? a : b) - 1], day: monthFirst ? b : a };
    }
    const parts = text.replace(/^(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?),? /, "")
      .replace(/ de /g, " ").replace(/([a-zç])\./g, "$1").replace(/, /g, " ");
    const match = /^(?:(\d{1,2}) ([a-zç]+)|([a-zç]+) (\d{1,2})) (\d{4})$/.exec(parts);
    if (!match) return null;
    const name = match[2] || match[3];
    const index = [...months, ...englishMonths].findIndex((month) =>
      name === month || name === month.slice(0, 3) || (name === "sept" && month === "september"));
    if (index < 0) return null;
    return { year: match[5], month: months[index % 12], day: match[1] || match[4] };
  }
  function dateMatches(field, slot) {
    const actual = readDate(field);
    return !!actual && actual.month === slot.month && actual.year === slot.year &&
      Number(actual.day) === Number(slot.day);
  }

  function scheduleFields() {
    const inputs = all("input");
    const date = only(inputs.filter((field) => /seletor de data|date picker|select date|^date$/i.test(label(field))));
    if (!date) return null;
    const hour = only(inputs.filter((field) => /^(horas|hours?)$/i.test(label(field))));
    const minute = only(inputs.filter((field) => /^(minutos|minutes?)$/i.test(label(field))));
    if (!hour || !minute) return null;
    const periods = inputs.filter(field => /^(am|pm)$/i.test(field.value.trim()) ||
      /^(am\/pm|day period|meridiem)$/i.test(label(field)));
    if (periods.length > 1 || (!periods.length && hour.getAttribute("aria-valuemax") === "12")) return null;
    return { date, hour, minute, period: periods[0] };
  }

  async function setScheduleDate(slot, date) {
    if (dateMatches(date, slot)) return;
    if (date.type === "date") {
      fill(date, dateIso(slot));
      return;
    }

    const expectedDay = new RegExp(`(?:^|[^0-9])0?${Number(slot.day)} de ${slot.month}(?: de)? ${slot.year}(?:$|[^0-9])`, "i");
    const englishDay = new RegExp(`\\b(?:${englishMonth(slot)} 0?${Number(slot.day)},?|0?${Number(slot.day)} ${englishMonth(slot)}) ${slot.year}\\b`, "i");
    const expectedMonth = new RegExp(`^(?:${slot.month}(?: de)?|${englishMonth(slot)}) ${slot.year}$`, "i");
    const dateButton = () => scheduleFields()?.date;
    date.click();

    function calendar() {
      const calendars = all('[role="dialog"], [role="grid"]').filter((region) =>
        /\b(?:janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|january|february|march|april|may|june|july|august|september|october|november|december)\b/i.test(label(region)) ||
        all("[aria-label], [role=heading], h2, h3, h4", region).some((node) =>
          [...months, ...englishMonths].some((month) => label(node).toLowerCase().includes(month))));
      return only(calendars.filter((region) => !calendars.some((outer) => outer !== region && outer.contains(region))));
    }

    function calendarDay(region) {
      const candidates = all('button, [role="button"], [role="gridcell"]', region)
        .filter((node) => enabled(node) && (expectedDay.test(label(node)) || englishDay.test(label(node)) ||
          node.getAttribute("data-date") === dateIso(slot)));
      return only(candidates.filter((node) => !candidates.some((child) => child !== node && node.contains(child))));
    }

    const current = readDate(date);
    const targetMonthIndex = Number(slot.year) * 12 + months.indexOf(slot.month);
    const currentMonthIndex = current?.month
      ? Number(current.year) * 12 + months.indexOf(current.month)
      : NaN;
    const region = await wait(calendar, "O calendário da Meta não abriu.", 2_500);
    if (!calendarDay(region) && targetMonthIndex === currentMonthIndex + 1) {
      await press(() => {
        const root = calendar();
        return root && only(all("button, [role=button]", root).filter((node) =>
          /^(próximo mês|mês seguinte|avançar um mês|next month)$/i.test(label(node))));
      }, "A Meta não mostrou o próximo mês no calendário.");
    }
    await press(() => {
      const root = calendar();
      if (!root) return null;
      const exactDay = calendarDay(root);
      if (exactDay) return exactDay;
      const monthShown = expectedMonth.test(label(root)) ||
        all("[aria-label], [role=heading], h2, h3, h4", root).some((node) => expectedMonth.test(label(node)));
      if (!monthShown) return null;
      return only(all("button, [role=button]", root).filter((node) =>
        enabled(node) && label(node) === String(Number(slot.day))));
    }, `A Meta não disponibilizou ${dateLabel(slot)} para agendar.`);
    await wait(() => {
      const field = dateButton();
      return field && dateMatches(field, slot);
    }, `A Meta não confirmou a data de ${dateLabel(slot)}.`, 4_500);
  }
  const spinValue = (field) => Number(field.getAttribute("aria-valuenow") || field.value || NaN);
  function hour24(fields) {
    const hour = spinValue(fields.hour);
    if (!fields.period) return hour;
    const period = fields.period.value.trim().toUpperCase();
    if (hour < 1 || hour > 12 || !["AM", "PM"].includes(period)) return NaN;
    return hour % 12 + (period === "PM" ? 12 : 0);
  }
  function finalButton() {
    const cancel = only(buttons("Cancelar"));
    if (!cancel) return null;
    for (let group = cancel.parentElement; group && group !== document.body; group = group.parentElement) {
      const candidates = buttons("Programar", group).filter((node) =>
        !node.matches('[aria-pressed], [aria-checked], [role="radio"], [role="switch"]'));
      if (candidates.length) return only(candidates);
    }
    return null;
  }
  function countScheduled(slot) {
    const hour = Number(slot.hour);
    const period = hour < 12 ? "am" : "pm";
    const time = new RegExp(`\\b(?:0?${hour}:${slot.minute}(?!\\s*[ap]m)|0?${hour % 12 || 12}:${slot.minute}\\s*${period})\\b`);
    const day = Number(slot.day);
    const month = `(?:${englishMonth(slot)}|${englishMonth(slot).slice(0, 3)}${slot.month === "setembro" ? "t?" : ""})`;
    const date = new RegExp(`\\b(?:0?${day} de ${slot.month}|${month}\\.? 0?${day}|0?${day} ${month})\\b`);
    const rows = all("tr, [role=row]");
    return rows.filter((row) => {
      const cells = Array.from(row.querySelectorAll("td, [role=cell], [role=gridcell]"));
      const value = [row.getAttribute("aria-label"), row.innerText, ...cells.map(label)]
        .filter(Boolean).join(" ").normalize("NFKC").toLowerCase();
      return /foto|photo/.test(value) && date.test(value) && time.test(value) &&
        (/\binstagram\b/.test(value) || Array.from(row.querySelectorAll("[aria-label], img")).some((node) =>
          /instagram/i.test(node.getAttribute("aria-label") || node.getAttribute("alt") || "")));
    }).length;
  }
  try {
    if (action === "read-account") {
      const profileName = (node) => {
        const value = (node.textContent || "").replace(/[\u200b-\u200f]/g, "").trim();
        return /^@[a-z0-9._]{1,30}$/i.test(value) ? value.slice(1).toLowerCase() : null;
      };
      const selectorNames = new Set(all('[role=combobox], button[aria-haspopup]').filter((node) =>
        node.getAttribute("aria-expanded") !== "true" &&
        node.querySelector('img[alt="Instagram"], [role=img][aria-label="Instagram"]'),
      ).map((node) => (node.textContent || "").replace(/[\u200b-\u200f]/g, "").trim().replace(/^@/, "").toLowerCase()));
      const names = new Set(all("h1, h2, [role=heading]").map(profileName).filter((name) => name && selectorNames.has(name)));
      const profileLinks = exact("a", "Ir para o Instagram");
      for (const link of profileLinks) {
        for (let group = link.parentElement, depth = 0; group && depth < 3; group = group.parentElement, depth++) {
          const profileNames = new Set(all("h1, h2, h3, [role=heading], span, strong", group).map(profileName).filter(Boolean));
          if (profileNames.size !== 1) continue;
          names.add([...profileNames][0]);
          break;
        }
      }
      const [username] = names;
      return { ok: names.size === 1, value: names.size === 1 ? username : null };
    }
    if (action === "scheduled" || action === "verify") {
      await wait(() => only(exact("[role=tab], a, button", "Programado")), "A aba Programado não carregou.");
      await wait(() => all("tr, [role=row]").length || /nenhum story|nenhum resultado|nenhuma atividade|no stories|no results|no activity|no scheduled stories/i.test(document.body.innerText),
        "A lista de Stories programados não carregou.");
      const value = action === "verify"
        ? await wait(() => countScheduled(input) || null, "Story ainda indisponível", 5_000).catch(() => 0)
        : countScheduled(input);
      return { ok: true, value };
    }
    await wait(() => assertDestination(input.username), `A Meta não confirmou @${input.username} como destino único.`);
    if (action === "check-composer") return { ok: true };
    if (action === "upload") {
      const [header, encoded] = input.photo.split(",", 2);
      const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], input.filename, { type: header.slice(5, -7) }));
      const upload = await wait(() => only(buttons("Adicionar foto/vídeo")),
        "A Meta não exibiu o botão Adicionar foto/vídeo.");
      const eligible = (field) => field instanceof HTMLInputElement && field.type === "file" &&
        !field.disabled && (!field.accept || /image|\.jpe?g|\.png/i.test(field.accept));
      const inputs = (root) => Array.from(root.querySelectorAll("input[type=file]")).filter(eligible);
      function nearbyInput() {
        for (let region = upload.parentElement; region && region !== document.body; region = region.parentElement) {
          const field = only(inputs(region));
          if (field) return field;
        }
        return only(inputs(document));
      }
      const file = nearbyInput();
      if (file) {
        file.files = transfer.files;
        file.dispatchEvent(new Event("change", { bubbles: true }));
      } else {
        const instructions = only(all("span, p, div").filter((node) =>
          !node.children.length && /^(?:arraste e solte fotos ou vídeos aqui|drag and drop photos or videos here)\.?$/i.test(label(node))));
        if (!instructions) throw new Error("A Meta não exibiu a área de upload da foto.");
        for (const type of ["dragenter", "dragover", "drop"]) {
          instructions.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }));
        }
      }
    }
    if (action === "sticker") {
      await press(() => only(buttons("Editar")), "A foto não ficou disponível para edição.");
      await press(() => only(buttons("Mais figurinhas")), "O compositor não exibiu as figurinhas.");
      function stickerText(except) {
        const dialog = only(all('[role="dialog"]'));
        if (!dialog) return null;
        const walker = document.createTreeWalker(dialog, NodeFilter.SHOW_TEXT);
        const matches = new Set();
        while (walker.nextNode()) {
          const text = walker.currentNode;
          const element = text.parentElement;
          if (element !== except && element?.getClientRects().length && /^(?:🔗\s*)?Link$/i.test(text.textContent.trim())) {
            matches.add(element);
          }
        }
        return only([...matches]);
      }
      function linkField() {
        return only(all("input").filter((node) => label(node) === "Link" || node.placeholder === "Link"));
      }
      function clickCenter(element) {
        const rect = element.getBoundingClientRect();
        const clientX = rect.left + rect.width / 2;
        const clientY = rect.top + rect.height / 2;
        const target = document.elementFromPoint(clientX, clientY);
        if (!target || !(element.closest('[role="tooltip"], [role="dialog"]')?.contains(target))) {
          throw new Error("O editor da figurinha não está visível.");
        }
        const options = { bubbles: true, cancelable: true, clientX, clientY, pointerType: "mouse", isPrimary: true };
        target.dispatchEvent(new PointerEvent("pointerdown", { ...options, buttons: 1 }));
        target.dispatchEvent(new MouseEvent("mousedown", { ...options, buttons: 1 }));
        target.dispatchEvent(new PointerEvent("pointerup", options));
        target.dispatchEvent(new MouseEvent("mouseup", options));
        target.dispatchEvent(new MouseEvent("click", options));
      }
      const sticker = await wait(() => stickerText(), "A figurinha de link não está disponível.");
      sticker.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 250));
      const popupOrSticker = await wait(() => {
        if (linkField()) return linkField();
        const canvasSticker = stickerText(sticker);
        if (canvasSticker) return canvasSticker;
        const dialog = only(all('[role="dialog"]'));
        if (!dialog) return null;
        const preview = all("img, canvas, [role=img]", dialog).map((node) => ({ node, rect: node.getBoundingClientRect() }))
          .filter(({ rect }) => rect.width >= 160 && rect.height >= 160)
          .sort((first, second) => second.rect.width * second.rect.height - first.rect.width * first.rect.height)[0];
        return preview?.node;
      }, "A Meta não abriu a figurinha na prévia.");
      if (!(popupOrSticker instanceof HTMLInputElement)) clickCenter(popupOrSticker);
      const link = await wait(linkField, "O campo URL da figurinha não está disponível.");
      const title = await wait(() => only(all("input").filter((node) => /texto de figurinha|sticker text|customize sticker text/i.test(`${label(node)} ${node.placeholder}`))),
        "O campo de texto da figurinha não está disponível.");
      fill(link, input.link);
      fill(title, input.title);
      if (link.value !== input.link || title.value !== input.title) throw new Error("A Meta não aplicou o link informado.");
      const tooltip = link.closest('[role="tooltip"]');
      if (!tooltip) throw new Error("A Meta não abriu o painel de edição do link.");
      const applyLink = await wait(() => only(buttons("Aplicar", tooltip).filter(enabled)), "A Meta recusou a figurinha.");
      clickCenter(applyLink);
      await wait(() => !linkField(), "A figurinha ainda está aberta para edição.");
      await press(() => {
        const dialog = only(all('[role="dialog"]'));
        return dialog && only(buttons("Aplicar", dialog));
      }, "A Meta não aplicou a edição da foto.");
      await wait(() => !buttons("Mais figurinhas").length, "A edição da foto ainda está aberta.");
    }
    if (action === "time") {
      await press(() => only(buttons("Programar").filter((node) => node.hasAttribute("aria-pressed"))),
        "A opção de programar o Story não está disponível.");
      const fields = await wait(() => scheduleFields(), "Não foi possível ler os controles de data e hora da Meta.");
      await setScheduleDate(input.slot, fields.date);
      for (const [name, maximum] of [["hour", 23], ["minute", 59]]) {
        const readField = () => scheduleFields()?.[name];
        const target = name === "hour" && fields.period
          ? Number(input.slot.hour) % 12 || 12
          : Number(input.slot[name]);
        const field = readField();
        if (!field) throw new Error(input.timeMismatch);
        if (spinValue(field) === target) continue;

        field.focus();
        field.select();
        const digits = String(target).padStart(2, "0");
        if (!document.execCommand("insertText", false, digits)) {
          fill(field, digits);
        }
        field.blur();
        await Promise.resolve();

        let current = spinValue(readField() ?? field);
        if (current === target) continue;
        if (!Number.isInteger(current) || current < 0 || current > maximum) {
          throw new Error(input.timeMismatch);
        }
        while (current !== target) {
          const control = readField();
          if (!control) throw new Error(input.timeMismatch);
          control.focus();
          const forward = current < target;
          const key = forward ? "ArrowUp" : "ArrowDown";
          const keyCode = forward ? 38 : 40;
          const event = { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true };
          control.dispatchEvent(new KeyboardEvent("keydown", event));
          control.dispatchEvent(new KeyboardEvent("keyup", event));
          const expected = current + (forward ? 1 : -1);
          await wait(() => {
            const currentField = readField();
            return currentField && spinValue(currentField) === expected;
          }, `O Business Suite não aceitou o ajuste de ${name === "hour" ? "hora" : "minutos"}. Confira o horário e tente novamente.`, 600);
          current = expected;
        }
        readField()?.blur();
      }
      const period = scheduleFields()?.period;
      if (period && period.value.trim().toUpperCase() !== (Number(input.slot.hour) >= 12 ? "PM" : "AM")) {
        period.focus();
        for (const type of ["keydown", "keyup"]) {
          period.dispatchEvent(new KeyboardEvent(type, { key: "ArrowUp", code: "ArrowUp", bubbles: true }));
        }
        period.blur();
      }
      await wait(() => {
        const observed = scheduleFields();
        return observed && dateMatches(observed.date, input.slot) &&
          hour24(observed) === Number(input.slot.hour) &&
          spinValue(observed.minute) === Number(input.slot.minute);
      }, input.timeMismatch, 1500);
    }
    if (action === "submit-ready" || action === "submit") {
      const button = await wait(() => {
        const final = finalButton();
        return final && enabled(final) ? final : null;
      }, input.submitUnavailable, 12_000);
      const fields = scheduleFields();
      if (!assertDestination(input.username) || !fields ||
          !dateMatches(fields.date, input.slot) ||
          hour24(fields) !== Number(input.slot.hour) ||
          spinValue(fields.minute) !== Number(input.slot.minute)) {
        throw new Error(input.timeMismatch);
      }
      if (action === "submit-ready") return { ok: true };
      button.click();
      await wait(() => /pode demorar um pouco para programar esse story|story foi programado|your story (?:was|has been) scheduled/i.test(document.body.innerText) ||
        location.pathname.includes("content_calendar"), "A Meta não confirmou o envio.");
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}
