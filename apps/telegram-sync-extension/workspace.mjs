import { telegramWebSelection } from "./connection.mjs";
import { downloadInfo } from "./media.mjs";
import {
  applyEdits, httpsLink, ledgerFor, managed, matchingBackup, messagesFor, requireWritable,
  rewriteLinks, runTransfer, safeError, snapshot, topicOf, waitSeconds,
} from "./operations.mjs";

const byId = (id) => document.getElementById(id);
const source = byId("source");
const destination = byId("destination");
const actionMenu = byId("operation-menu");
const actionForm = byId("operation-form");
const actionTitle = byId("operation-title");
const back = byId("back-to-actions");
const downloadOrigin = byId("download-origin");
const refreshDownload = byId("refresh-download");
const manualDownload = byId("manual-download");
const manualSource = byId("manual-download-source");
const manualTopic = byId("manual-download-topic");
const downloadTypes = byId("download-types");
const allMedia = byId("all-media");
const mediaChoices = [...document.querySelectorAll('[name="media-type"]')];
const actions = {
  download: "Download em lote",
  forward: "Encaminhamento",
  edit: "Editar links",
  automation: "Automação",
};
const list = byId("operation-preview");
const execute = byId("execute");
const pause = byId("pause");
const restore = byId("restore");
const preview = byId("preview");
const status = byId("operation-status");
const report = (message) => { status.textContent = message; };
let session;

function option(select, value, text) {
  const item = new Option(text, String(value));
  select.add(item);
}

function row(text) {
  const element = document.createElement("li");
  element.textContent = text;
  return element;
}

function history(current, message) {
  const entries = current.ledger.get("history") ?? [];
  current.ledger.put("history", [new Date().toLocaleString("pt-BR") + " · " + message, ...entries].slice(0, 40));
  renderHistory(current);
}

function renderHistory(current) {
  byId("operation-history").replaceChildren(...(current.ledger.get("history") ?? []).map(row));
}

function invalidate() {
  if (!session) return;
  session.review = null;
  session.downloadPlan = null;
  list.replaceChildren();
  updateExecute();
}

function updateExecute() {
  const owner = session;
  if (owner?.work) {
    execute.disabled = true;
    return;
  }
  if (owner?.mode === "download") {
    const counts = owner.downloadPlan?.counts;
    preview.disabled = !owner.downloadSelection;
    downloadTypes.hidden = !counts;
    execute.disabled = !counts || !mediaChoices.some((choice) => choice.checked && counts.has(choice.value));
    return;
  }
  const review = owner?.review;
  execute.hidden = !review;
  execute.disabled = !review || (review.mode === "automation"
    ? !!owner.automation : !review.items.some((item) => item.selected !== false));
}

function updateFields() {
  const mode = session?.mode;
  actionMenu.hidden = !!mode;
  actionForm.hidden = !mode;
  actionTitle.textContent = actions[mode] ?? "";
  byId("source-fields").hidden = !mode || mode === "download";
  byId("source-label").textContent = mode === "edit" ? "Canal para editar" : "Origem";
  byId("destination-fields").hidden = !["forward", "automation"].includes(mode);
  byId("download-fields").hidden = mode !== "download";
  byId("period-field").hidden = mode !== "download";
  byId("limit-field").hidden = !["forward", "edit"].includes(mode);
  byId("limit").max = mode === "forward" ? "100" : "300";
  byId("forward-fields").hidden = mode !== "forward";
  byId("target-field").hidden = !["edit", "automation"].includes(mode);
  byId("original-field").hidden = mode !== "automation";
  byId("automation-fields").hidden = mode !== "automation";
  byId("plain-links-field").hidden = mode !== "edit";
  byId("operation-options").hidden = mode === "automation";
  restore.hidden = mode !== "edit" || !session?.ledger.get("backup." + source.value);
  preview.hidden = false;
  preview.disabled = false;
  preview.textContent = mode === "download" ? "Analisar conversa" : "Preparar revisão";
  execute.hidden = mode !== "download";
  if (mode === "download") execute.textContent = "Iniciar download";
  pause.disabled = !session?.automation;
  pause.hidden = !session?.automation;
  pause.textContent = session?.automation ? "Pausar automação" : "Pausar";
  invalidate();
  if (mode === "download") execute.hidden = false;
}

async function activeWebSelection(owner) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return telegramWebSelection(tab?.url, owner.entries);
}

function sameOrigin(left, right) {
  return left?.peerId === right?.peerId && left?.topic === right?.topic;
}

function displayDownloadSource(owner, selection) {
  const previous = owner.downloadSelection;
  owner.downloadSelection = selection;
  if (!sameOrigin(previous, selection) || previous?.manual !== selection?.manual) {
    invalidate();
  }
  const peer = owner.entries.get(selection?.peerId);
  downloadOrigin.textContent = peer
    ? peer.title + (selection.topic ? " · Tópico " + selection.topic : "")
    : "Abra o tópico no Telegram Web ou escolha a conversa e o tópico abaixo.";
  manualDownload.hidden = false;
  refreshDownload.hidden = false;
  updateExecute();
}

async function updateDownloadSource(owner) {
  if (owner !== session || owner.mode !== "download" || owner.work || owner.pickingFolder ||
      owner.downloadSelection?.manual || manualSource.value) return;
  const request = {};
  owner.downloadRequest = request;
  let selection = null;
  try { selection = await activeWebSelection(owner); } catch {}
  if (owner !== session || owner.mode !== "download" || owner.downloadRequest !== request || owner.work || owner.pickingFolder) return;
  if (owner.entries.get(selection?.peerId)?.isForum && !selection.topic) selection = null;
  displayDownloadSource(owner, selection);
}

let pendingDownload = false;
byId("open-download").addEventListener("click", () => {
  byId("advanced").open = true;
  pendingDownload = true;
  byId("connection-card").scrollIntoView({ block: "start" });
  byId("connection").elements.license.focus();
});

export function setWorkspace(current, entries, verify) {
  if (session?.current !== current) {
    clearWorkspace();
    session = {
      current, verify, ledger: ledgerFor(current.account), entries: new Map(), automation: null,
    };
  }
  const previousSource = source.value;
  const previousDestination = destination.value;
  session.entries = new Map(entries.map(({ peer, item }) => [item.id, peer]));
  source.replaceChildren();
  destination.replaceChildren();
  manualSource.replaceChildren();
  option(source, "", "Escolha um grupo ou canal");
  option(destination, "", "Escolha um grupo ou canal");
  option(manualSource, "", "Escolha um grupo ou canal");
  for (const { peer, item } of entries) {
    option(source, item.id, item.title + " · " + item.type);
    if (!peer.hasContentProtection) option(manualSource, item.id, item.title + " · " + item.type);
    if (managed(peer, "post")) option(destination, item.id, item.title + " · " + item.type);
  }
  source.value = session.entries.has(previousSource) ? previousSource : "";
  destination.value = Array.from(destination.options).some((item) => item.value === previousDestination)
    ? previousDestination : "";
  byId("workspace").hidden = false;
  byId("download-entry").hidden = true;
  if (pendingDownload) {
    pendingDownload = false;
    session.mode = "download";
  }
  updateFields();
  if (session.mode === "download") void updateDownloadSource(session);
  void fillTopics(source, byId("source-topic"));
  void fillTopics(destination, byId("destination-topic"));
  renderHistory(session);
}

export function clearWorkspace() {
  if (session?.automation) clearTimeout(session.automation.timer);
  session?.work?.abort();
  session = null;
  for (const field of [refreshDownload, manualSource, manualTopic, byId("period")]) field.disabled = false;
  preview.disabled = false;
  back.disabled = false;
  pause.hidden = true;
  pause.disabled = true;
  execute.disabled = true;
  byId("workspace").hidden = true;
  byId("download-entry").hidden = false;
  list.replaceChildren();
  byId("operation-history").replaceChildren();
  report("");
}

async function fillTopics(select, field) {
  const current = session;
  if (!current) return;
  const id = select.value;
  field.replaceChildren();
  option(field, "", "Todos os tópicos");
  const peer = current.entries.get(id);
  field.parentElement.hidden = !peer?.isForum;
  if (!peer?.isForum) return;
  if (select === manualSource) {
    field.options[0].text = "Escolha um tópico";
    option(field, "1", "Geral");
    option(field, "all", "Todos os tópicos");
  }
  if (select === destination) field.options[0].text = "Tópico Geral";
  try {
    await current.verify();
    for await (const topic of current.current.tg.iterForumTopics(peer.inputPeer, { limit: select === manualSource ? Infinity : 100 })) {
      if (current !== session || select.value !== id) return;
      if (select === manualSource && topic.id === 1) continue;
      if (!topic.isClosed || select !== destination) option(field, topic.id, topic.title);
    }
  } catch {
    if (current === session) report("Não foi possível listar os tópicos. Confira as permissões.");
  }
}

function formSelection(owner) {
  const from = owner.entries.get(source.value);
  const to = owner.entries.get(destination.value);
  const mode = owner.mode;
  const topic = Number(byId("source-topic").value) || undefined;
  const toTopic = Number(byId("destination-topic").value) || undefined;
  const limit = Number(byId("limit").value);
  if (!from) throw new Error("Escolha o grupo ou canal de origem.");
  if (["forward", "automation"].includes(mode) && (!to || to.id === from.id)) {
    throw new Error("Escolha um grupo ou canal diferente para o destino.");
  }
  if (mode !== "automation" && (!Number.isInteger(limit) || limit < 1 ||
    limit > (mode === "forward" ? 100 : 300))) {
    throw new Error("Informe um limite entre 1 e " + (mode === "forward" ? 100 : 300) + ".");
  }
  return { mode, from, to, topic, toTopic, limit,
    hideAuthor: byId("hide-author").checked || byId("hide-caption").checked,
    hideCaption: byId("hide-caption").checked };
}

async function checkTopic(tg, chat, id, writing = false) {
  if (!id) return;
  if (!chat.isForum) throw new Error("Confira o tópico selecionado.");
  const [topic] = await tg.getForumTopicsById(chat.inputPeer, id);
  if (!topic || (writing && topic.isClosed)) throw new Error("Confira se o tópico existe e está aberto.");
}

function transferable(message) {
  return !!message?.canBeForwarded && !message.isContentProtected &&
    !message.raw?.media?.ttlSeconds && !!snapshot(message);
}

async function prepare(owner) {
  invalidate();
  const plan = formSelection(owner);
  const tg = owner.current.tg;
  await owner.verify();
  const from = await tg.getChat(plan.from.inputPeer);
  if (from.hasContentProtection) throw new Error("Este grupo ou canal restringe o uso deste conteúdo.");
  if (plan.mode === "edit" && !managed(from, "edit")) {
    throw new Error("Confira se você pode editar publicações desse canal.");
  }
  if (plan.to) {
    const target = await requireWritable(tg, plan.to.inputPeer, "post");
    await checkTopic(tg, target, plan.toTopic, true);
  }
  await checkTopic(tg, from, plan.topic);
  plan.items = [];
  if (plan.mode === "edit") {
    const target = httpsLink(byId("link-target").value);
    for await (const message of messagesFor(tg, from, plan)) {
      const before = snapshot(message);
      const after = before && rewriteLinks(before, { destination: target, plain: byId("plain-links").checked });
      if (after) plan.items.push({ id: message.id, before, after });
    }
  }
  if (plan.mode === "automation") {
    const original = byId("link-original").value.trim();
    const target = byId("link-target").value.trim();
    plan.rules = original || target ? [{ from: httpsLink(original), to: httpsLink(target) }] : [];
    plan.cursor = (await tg.getHistory(from.inputPeer, { limit: 1 }))[0]?.id ?? 0;
  }
  if (plan.mode === "forward") {
    for await (const message of messagesFor(tg, from, plan)) {
      if (transferable(message)) plan.items.push({ id: message.id, text: message.text, selected: true });
    }
  }
  if (owner !== session || owner.work?.signal.aborted) return;
  owner.review = plan;
  if (plan.mode === "automation") {
    list.append(row(plan.from.title + " → " + plan.to.title +
      (plan.rules.length ? " · troca de link configurada" : " · manter links")));
    if (plan.rules.length) list.append(row(plan.rules[0].from + " → " + plan.rules[0].to));
  } else {
    for (const item of plan.items) {
      if (plan.mode === "edit") {
        const links = (data) => data.entities.filter((e) => e._ === "messageEntityTextUrl" || e._ === "messageEntityUrl")
          .map((e) => e.url ?? data.text.slice(e.offset, e.offset + e.length)).join(", ");
        list.append(row("#" + item.id + " · " + links(item.before) + " → " + links(item.after)));
      } else {
        const element = row("");
        const label = document.createElement("label");
        label.className = "check";
        const box = document.createElement("input");
        box.type = "checkbox";
        box.checked = true;
        box.addEventListener("change", () => {
          item.selected = box.checked;
          execute.disabled = !plan.items.some((entry) => entry.selected);
        });
        label.append(box, "#" + item.id + " · " + (item.text?.slice(0, 140) || "Mídia"));
        element.append(label);
        list.append(element);
      }
    }
  }
  execute.textContent = { forward: "Confirmar encaminhamento", edit: "Aplicar alterações",
    automation: "Ativar automação" }[plan.mode];
  updateExecute();
  report(execute.disabled ? "Nenhuma publicação elegível para esta seleção." : "Confira os detalhes antes de executar.");
}

function fileType(file) {
  return mediaChoices.some((choice) => choice.value === file.media.type) ? file.media.type : "other";
}

async function requireDownloadChat(tg, plan) {
  const chat = await tg.getChat(plan.from.inputPeer);
  if (chat.hasContentProtection) throw new Error("Este grupo ou canal restringe o salvamento de conteúdo.");
  await checkTopic(tg, chat, plan.topic);
  return chat;
}

async function confirmDownloadSource(owner, selection) {
  if (selection.manual) {
    if (owner.downloadSelection !== selection) throw new Error("A conversa escolhida mudou. Analise a origem novamente.");
  } else if (!sameOrigin(await activeWebSelection(owner), selection)) {
    throw new Error("A conversa aberta mudou. Analise o tópico novamente.");
  }
}

async function analyzeDownload(owner, signal) {
  invalidate();
  const selection = owner.downloadSelection;
  const from = owner.entries.get(selection?.peerId);
  if (!from) throw new Error("Escolha a conversa e o tópico antes de analisar.");
  const plan = { from, selection, topic: selection.topic, days: Number(byId("period").value),
    limit: Infinity, items: [], counts: new Map() };
  const tg = owner.current.tg;
  await confirmDownloadSource(owner, selection);
  const chat = await requireDownloadChat(tg, plan);
  const seen = new Set();
  report("Analisando o histórico disponível…");
  for await (const message of messagesFor(tg, chat, plan)) {
    signal.throwIfAborted();
    if (seen.has(message.id)) continue;
    seen.add(message.id);
    if (seen.size % 100 === 0) {
      await owner.verify();
      report(seen.size + " mensagens do histórico analisadas · " + plan.items.length + " arquivos encontrados");
    }
    const file = downloadInfo(message, Infinity);
    if (!file) continue;
    const type = fileType(file);
    plan.items.push({ id: message.id, type, filename: file.filename, size: file.media.fileSize });
    plan.counts.set(type, (plan.counts.get(type) ?? 0) + 1);
  }
  signal.throwIfAborted();
  await confirmDownloadSource(owner, selection);
  signal.throwIfAborted();
  if (owner !== session || plan.days !== Number(byId("period").value)) return;
  owner.downloadPlan = plan;
  list.replaceChildren(...mediaChoices.map((choice) =>
    row(choice.parentElement.textContent.trim() + ": " + (plan.counts.get(choice.value) ?? 0))));
  report("Análise concluída · " + seen.size + " mensagens analisadas · " + plan.items.length + " arquivos disponíveis.");
}

async function downloadBatch(owner, plan, root, signal) {
  const tg = owner.current.tg;
  const chat = await requireDownloadChat(tg, plan);
  let folder;
  try { folder = await root.getDirectoryHandle("Telegram Sync " + chat.id, { create: true }); }
  catch { throw new Error("A pasta escolhida não permite gravar arquivos. Escolha outra pasta."); }
  let done = 0, skipped = 0, failed = 0;
  const selected = plan.items.filter(({ type }) => plan.categories.has(type));
  report("Preparando " + selected.length + " arquivos de " + chat.title + "…");
  for (let offset = 0; offset < selected.length && !signal.aborted; offset += 20) {
    await owner.verify();
    signal.throwIfAborted();
    const batch = selected.slice(offset, offset + 20);
    const messages = await tg.getMessages(chat.inputPeer, batch.map(({ id }) => id));
    const byId = new Map(messages.filter(Boolean).map((message) => [message.id, message]));
    for (const item of batch) {
      if (signal.aborted) break;
      const message = byId.get(item.id);
      const file = downloadInfo(message, Infinity);
      const type = item.type;
      if (!file || (plan.topic && topicOf(message) !== plan.topic) ||
          fileType(file) !== type || file.filename !== item.filename || file.media.fileSize !== item.size) {
        failed++;
        continue;
      }
      try {
        const category = await folder.getDirectoryHandle(type === "other" ? "outros" : type, { create: true });
        const target = await category.getFileHandle(file.filename, { create: true });
        const existing = await target.getFile();
        if (existing.size === file.media.fileSize) {
          skipped++;
          continue;
        }
        const stream = await target.createWritable();
        try {
          let bytes = 0;
          for await (const chunk of tg.downloadAsIterable(file.media, { abortSignal: signal })) {
            if (signal.aborted) throw signal.reason;
            await stream.write(chunk);
            bytes += chunk.byteLength;
          }
          if (bytes !== file.media.fileSize) throw new Error("Download incompleto.");
          await stream.close();
        } catch (error) {
          await stream.abort().catch(() => {});
          throw error;
        }
        done++;
      } catch (error) {
        if (signal.aborted) break;
        if (waitSeconds(error)) throw error;
        failed++;
      }
      report(`${done} salvos · ${skipped} já existentes · ${failed} com erro`);
    }
  }
  const total = done + " salvos · " + skipped + " já existentes · " + failed + " com erro";
  const message = signal.aborted ? "Pausado · " + total : "Download · " + total;
  report(message);
  history(owner, message);
}

async function forwardBatch(owner, plan) {
  const tg = owner.current.tg;
  const from = await requireWritable(tg, plan.from.inputPeer, "source");
  const to = await requireWritable(tg, plan.to.inputPeer, "post");
  await checkTopic(tg, from, plan.topic);
  await checkTopic(tg, to, plan.toTopic, true);
  const ids = plan.items.filter(({ selected }) => selected).map(({ id }) => id).sort((a, b) => a-b);
  const live = await tg.getMessages(from.inputPeer, ids);
  if (live.length !== ids.length || live.some((message) =>
    !transferable(message) || (plan.topic && topicOf(message) !== plan.topic))) {
    throw new Error("A revisão ficou desatualizada. Refaça a seleção antes de enviar.");
  }
  const key = "forward." + [from.id, to.id, plan.toTopic ?? 0, ids.join(",")].join(".");
  const sent = await runTransfer(owner.ledger, key, async () => {
    const messages = await tg.forwardMessagesById({ fromChatId: from.inputPeer, toChatId: to.inputPeer,
      messages: ids, noAuthor: plan.hideAuthor, noCaption: plan.hideCaption, toThreadId: plan.toTopic });
    if (messages.length !== ids.length) throw new Error("Envio parcialmente confirmado. Confira o destino.");
    return messages.map((message) => message.id);
  });
  report(sent.length + " publicações confirmadas no destino.");
  history(owner, "Encaminhamento · " + sent.length + " publicações");
}

async function editBatch(owner, plan, signal, undo = false) {
  const tg = owner.current.tg;
  const chat = await requireWritable(tg, plan.from.inputPeer, "edit");
  const key = "backup." + chat.id;
  if (chat.hasContentProtection) throw new Error("Este canal restringe o uso deste conteúdo.");
  if (!undo) owner.ledger.put(key, plan.items);
  await applyEdits(tg, chat, plan.items, {
    restore: undo,
    async checkpoint(index) {
      signal.throwIfAborted();
      owner.current.abort.signal.throwIfAborted();
      if (index % 10 === 0) await owner.verify();
    },
    report,
  });
  history(owner, undo ? "Restauração · consulte os conflitos acima" : "Edição de links · " + plan.items.length + " revisadas");
}

async function exclusive(owner, action) {
  return navigator.locks.request("telegram-sync-" + owner.current.account, { ifAvailable: true },
    (lock) => {
      if (!lock) throw new Error("A automação ou outra aba está usando esta conta. Aguarde e tente novamente.");
      return action();
    });
}

async function startAutomation(owner, plan) {
  if (owner.automation) throw new Error("A automação atual precisa ser pausada antes de iniciar outra.");
  const key = "automation." + [plan.from.id, plan.topic ?? 0, plan.to.id, plan.toTopic ?? 0].join(".");
  const config = JSON.stringify(plan.rules);
  const stored = owner.ledger.get(key);
  if (stored && stored.config !== config) throw new Error("A automação existente usa outros links. Use a configuração anterior para retomar.");
  const progress = stored ?? { cursor: plan.cursor, config, copies: [] };
  owner.ledger.put(key, progress);
  const runtime = { timer: null };
  owner.automation = runtime;
  pause.textContent = "Pausar automação";
  pause.disabled = false;
  report("Automação ativa. Aguardando novas publicações.");
  history(owner, "Automação ativada · " + plan.from.title + " → " + plan.to.title);

  async function tick() {
    if (owner !== session || owner.automation !== runtime) return;
    const active = () => owner === session && owner.automation === runtime;
    let next = 60000;
    try {
      await exclusive(owner, async () => {
        await owner.verify();
        const tg = owner.current.tg;
        const from = await requireWritable(tg, plan.from.inputPeer, "source");
        const to = await requireWritable(tg, plan.to.inputPeer, "post");
        await checkTopic(tg, from, plan.topic);
        await checkTopic(tg, to, plan.toTopic, true);
        for await (const message of messagesFor(tg, from, { minId: progress.cursor, reverse: true, limit: 40 })) {
          if (!active()) return;
          if (message.id <= progress.cursor) continue;
          const eligible = (entry) => transferable(entry) && (!plan.topic || topicOf(entry) === plan.topic);
          if (eligible(message)) {
            const group = message.groupedId
              ? (await tg.getMessageGroup({ message })).sort((a, b) => a.id - b.id)
              : [message];
            if (group.length && group.every(eligible)) {
              const posts = group.map((entry) => {
                const original = snapshot(entry);
                const expected = rewriteLinks(original, { rules: plan.rules }) ?? original;
                return { entry, expected, media: expected.media ? entry.media?.inputMedia : null };
              });
              if (posts.every(({ expected, media }) => !expected.media || media) &&
                (posts.length === 1 || posts.every(({ media }) => media))) {
                const ids = await runTransfer(owner.ledger, key + "." + group[0].id, async () => {
                  const replyTo = plan.toTopic === 1 ? undefined : plan.toTopic;
                  if (posts.length > 1) {
                    const album = await tg.sendMediaGroup(to.inputPeer,
                      posts.map(({ media, expected }) => ({ ...media, caption: expected })), { replyTo });
                    if (album.length !== posts.length) throw new Error("Envio parcialmente confirmado. Confira o destino.");
                    return album.map((item) => item.id).sort((a, b) => a - b);
                  }
                  const { expected, media } = posts[0];
                  const sent = media
                    ? await tg.sendMedia(to.inputPeer, media, { caption: expected, replyTo })
                    : await tg.sendText(to.inputPeer, expected, { disableWebPreview: !expected.preview, replyTo });
                  return [sent.id];
                });
                if (!active()) return;
                for (const [index, { entry, expected }] of posts.entries()) {
                  if (!progress.copies.some((copy) => copy.source === entry.id)) {
                    progress.copies.push({ source: entry.id, target: ids[index], expected });
                  }
                }
                progress.copies = progress.copies.slice(-50);
              }
            }
            // Advance per received message so an interleaved post isn't skipped by an album.
          }
          progress.cursor = Math.max(progress.cursor, message.id);
          owner.ledger.put(key, progress);
        }
        for (const copy of progress.copies.slice(-15)) {
          if (!active()) return;
          const [original] = await tg.getMessages(from.inputPeer, [copy.source]);
          const liveSource = snapshot(original);
          if (!liveSource || liveSource.media !== copy.expected.media) continue;
          const expected = rewriteLinks(liveSource, { rules: plan.rules }) ?? liveSource;
          if (matchingBackup(expected, copy.expected)) continue;
          const [live] = await tg.getMessages(to.inputPeer, [copy.target]);
          const current = snapshot(live);
          if (!matchingBackup(current, expected)) {
            if (!matchingBackup(current, copy.expected)) continue;
            await tg.editMessage({ chatId: to.inputPeer, message: copy.target, text: expected,
              disableWebPreview: !expected.preview });
          }
          copy.expected = expected;
          owner.ledger.put(key, progress);
        }
      });
      if (active()) report("Automação ativa · última consulta " + new Date().toLocaleTimeString("pt-BR"));
    } catch (error) {
      if (!active()) return;
      const retry = waitSeconds(error);
      if (retry) next = Math.max(next, retry * 1000);
      else if (/confirmação|cópia alterada/.test(error?.message ?? "")) {
        owner.automation = null;
        pause.disabled = true;
        history(owner, "Automação em revisão · confira o destino");
        report(safeError(error));
        return;
      }
      report("Automação · " + safeError(error));
    }
    if (active()) runtime.timer = setTimeout(tick, next);
  }
  runtime.timer = setTimeout(tick, 1000);
}

async function run(owner, action) {
  if (owner.work) return;
  const work = new AbortController();
  owner.work = work;
  if (owner.mode === "download") {
    for (const field of [refreshDownload, manualSource, manualTopic, byId("period")]) field.disabled = true;
  }
  preview.disabled = true;
  back.disabled = true;
  execute.disabled = true;
  pause.hidden = false;
  pause.disabled = false;
  pause.textContent = "Pausar";
  try {
    await exclusive(owner, async () => {
      await owner.verify();
      work.signal.throwIfAborted();
      await action(work.signal);
    });
  } catch (error) {
    if (owner === session) report(work.signal.aborted ? "Operação pausada." : safeError(error));
  } finally {
    if (owner === session) {
      owner.work = null;
      for (const field of [refreshDownload, manualSource, manualTopic, byId("period")]) field.disabled = false;
      preview.disabled = false;
      back.disabled = false;
      pause.hidden = !owner.automation;
      pause.disabled = !owner.automation;
      pause.textContent = owner.automation ? "Pausar automação" : "Pausar";
      updateExecute();
      if (owner.mode === "download") void updateDownloadSource(owner);
      restore.hidden = owner.mode !== "edit" || !owner.ledger.get("backup." + source.value);
    }
  }
}

for (const button of actionMenu.querySelectorAll("[data-operation]")) {
  button.addEventListener("click", () => {
    if (!session || session.work) return;
    session.mode = button.dataset.operation;
    byId("operation-options").open = false;
    if (session.mode === "forward" && Number(byId("limit").value) > 100) byId("limit").value = "100";
    report("");
    updateFields();
    actionTitle.focus();
    if (session.mode === "download") {
      session.downloadSelection = null;
      manualSource.value = "";
      manualTopic.parentElement.hidden = true;
      void updateDownloadSource(session);
    }
  });
}
back.addEventListener("click", () => {
  if (!session || session.work) return;
  const previous = session.mode;
  session.mode = null;
  report("");
  updateFields();
  actionMenu.querySelector('[data-operation="' + previous + '"]')?.focus();
});
refreshDownload.addEventListener("click", () => {
  if (!session || session.work || session.pickingFolder) return;
  displayDownloadSource(session, null);
  manualSource.value = "";
  manualTopic.parentElement.hidden = true;
  manualDownload.open = false;
  void updateDownloadSource(session);
});
function selectManualOrigin() {
  if (!session || session.work || session.pickingFolder || session.mode !== "download") return;
  session.downloadRequest = null;
  const peer = session.entries.get(manualSource.value);
  const selectedTopic = manualTopic.value;
  const selection = peer && (!peer.isForum || selectedTopic) ? {
    peerId: manualSource.value, manual: true, topic: peer.isForum ? Number(selectedTopic) || undefined : undefined,
  } : null;
  displayDownloadSource(session, selection);
}
manualSource.addEventListener("change", () => {
  if (!session || session.work || session.pickingFolder) return;
  void fillTopics(manualSource, manualTopic);
  selectManualOrigin();
  if (!manualSource.value) void updateDownloadSource(session);
});
manualTopic.addEventListener("change", selectManualOrigin);
chrome.tabs.onActivated.addListener(() => { if (session) void updateDownloadSource(session); });
chrome.tabs.onUpdated.addListener((_id, change, tab) => {
  if (change.url && tab.active && session) void updateDownloadSource(session);
});
function updateMedia() {
  const checked = mediaChoices.filter((choice) => choice.checked).length;
  allMedia.checked = checked === mediaChoices.length;
  allMedia.indeterminate = checked > 0 && checked < mediaChoices.length;
  updateExecute();
}
allMedia.addEventListener("change", () => {
  for (const choice of mediaChoices) choice.checked = allMedia.checked;
  updateMedia();
});
for (const choice of mediaChoices) choice.addEventListener("change", updateMedia);
source.addEventListener("change", () => { updateFields(); void fillTopics(source, byId("source-topic")); });
destination.addEventListener("change", () => { invalidate(); void fillTopics(destination, byId("destination-topic")); });
for (const id of ["source-topic", "destination-topic", "period", "limit", "link-target", "link-original",
  "hide-author", "hide-caption", "plain-links"]) {
  byId(id).addEventListener("input", invalidate);
}
preview.addEventListener("click", () => {
  const owner = session;
  if (owner && !preview.disabled) void run(owner, (signal) => owner.mode === "download" ? analyzeDownload(owner, signal) : prepare(owner));
});
execute.addEventListener("click", async () => {
  const owner = session;
  if (!owner || owner.work || owner.pickingFolder) return;
  if (owner.mode === "download") {
    const analyzed = owner.downloadPlan;
    const categories = new Set(mediaChoices.filter((choice) => choice.checked && analyzed?.counts.has(choice.value))
      .map((choice) => choice.value));
    if (!analyzed || !categories.size) return;
    const plan = { ...analyzed, categories };
    let folder;
    owner.pickingFolder = true;
    try { folder = await window.showDirectoryPicker({ mode: "readwrite" }); }
    catch (error) {
      report(error?.name === "AbortError"
        ? "Nenhuma pasta foi confirmada. Se o Chrome recusou a pasta, tente uma subpasta."
        : "O Chrome não conseguiu abrir a pasta de destino. Confira as permissões e tente de novo.");
      return;
    } finally {
      owner.pickingFolder = false;
    }
    if (owner !== session || owner.mode !== "download" || owner.downloadPlan !== analyzed) return;
    void run(owner, async (signal) => {
      try { await confirmDownloadSource(owner, plan.selection); }
      catch (error) {
        invalidate();
        throw error;
      }
      await downloadBatch(owner, plan, folder, signal);
    });
    return;
  }
  const plan = owner.review;
  if (!plan) return;
  void run(owner, async (signal) => {
    if (plan.mode === "automation") await startAutomation(owner, plan);
    else if (plan.mode === "edit") await editBatch(owner, plan, signal);
    else await forwardBatch(owner, plan);
  });
});
pause.addEventListener("click", () => {
  if (session?.work) session.work.abort();
  else if (session?.automation) {
    clearTimeout(session.automation.timer);
    session.automation = null;
    pause.disabled = true;
    pause.hidden = true;
    updateExecute();
    if (!session.mode) session.mode = "automation";
    updateFields();
    report("Automação pausada. Revise a mesma origem e o mesmo destino para retomar.");
  }
});
restore.addEventListener("click", () => {
  const owner = session;
  const from = owner?.entries.get(source.value);
  const items = owner?.ledger.get("backup." + source.value);
  if (from && items && window.confirm("Restaurar os links do último backup deste canal?")) {
    void run(owner, (signal) => editBatch(owner, { from, items }, signal, true));
  }
});
