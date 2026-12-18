// Simulação isolada por contato e solicitação. Minutos relativos, sem transporte de mensagens.
import { readFileSync, writeFileSync } from "node:fs";
import { matchesManychatKeyword, safeManychatLink } from "../src/lib/manychat-rules.ts";

export function validate(cfg, r) {
  const b = cfg.botoes;
  const links = [r.link_publico, b[1].url || b[1].urlNoPilotoEnquantoPendente, b[2].url].map((v) =>
    safeManychatLink(v || ""),
  );
  if (!r.id || !r.palavra?.trim() || links.includes(null) || new Set(links).size !== 3)
    throw Error("Confira palavra, ID e os três destinos HTTPS.");
  const invite = cfg.followUp.conviteWhatsApp;
  if (!/^https:\/\/chat\.whatsapp\.com\/[\w-]+$/.test(links[2]) || invite.url !== links[2])
    throw Error("Confira o grupo configurado.");
  if (
    cfg.followUp.delayMinutos !== 30 ||
    invite.delayMinutosDepoisDaPergunta !== 120 ||
    !invite.enviarComOuSemResposta
  )
    throw Error("Confira os prazos e a configuração do convite.");
  return ["GUIA COMPLETO", "COPIE MINHA SKILL", "PROMPTS GRÁTIS"].map((name, i) => [
    name,
    links[i],
  ]);
}

export function preview(cfg, rules, entry, events) {
  const rows = rules.filter(
    (r) =>
      matchesManychatKeyword(entry.text, r.palavra) &&
      (entry.channel === "dm" || (entry.channel === "comment" && r.id === entry.id)),
  );
  if (rows.length !== 1) return [];
  const buttons = validate(cfg, rows[0]),
    f = cfg.followUp,
    inv = f.conviteWhatsApp;
  const result = [];
  let time = 0,
    phase = "opening",
    last = entry.channel === "dm" ? 0 : -Infinity,
    due = Infinity;
  function emit(kind, text, buttons = []) {
    result.push({ time, kind, text, buttons });
  }
  emit("opening", cfg.primeiraMensagem, ["Quero receber"]);
  const seen = new Set();
  for (const [at, action, confirmed, eventId] of events) {
    if (eventId && seen.has(eventId)) continue;
    if (eventId) seen.add(eventId);
    if (!Number.isFinite(at) || at < time) throw Error("Cronologia inválida");
    time = at;
    if (action === "pause") break;
    if (action === "confirm") {
      if (phase !== "checking" || time - last >= 1440) continue;
      if (confirmed === true) {
        emit("guide", cfg.mensagemDeEntrega, buttons);
        phase = "sending";
      } else {
        emit("follow", "Siga o perfil e volte para confirmar.", cfg.seNaoSegue);
        phase = "waiting";
      }
    } else if (action === "accepted") {
      if (phase === "sending" && time - last < 1440) {
        phase = "delivered";
        due = time + f.delayMinutos;
      }
    } else if (action === "tick") {
      if (time - last >= 1440) {
        phase = "expired";
        continue;
      }
      if (time < due) continue;
      if (phase === "delivered") {
        emit("question", f.mensagem, Object.keys(f.respostas));
        phase = "asked";
        due = time + inv.delayMinutosDepoisDaPergunta;
      } else if (phase === "asked") {
        emit(
          "invite",
          "Quer receber prompt grátis, trocar ideia, tirar dúvida e receber mais conteúdos? Entre no nosso grupo do WhatsApp.",
          [["Entrar no grupo", inv.url]],
        );
        phase = "done";
      }
    } else {
      const text = action.trim().normalize("NFKC");
      if (
        /^(sair|pare|parar|stop|remover|descadastrar|cancelar|não quero mais)[\s.!?]*$/iu.test(text)
      ) {
        emit("stop", "Descadastro. Sequência encerrada.");
        break;
      }
      if (!text) continue;
      if (time - last >= 1440 && phase !== "opening") phase = "expired";
      last = time;
      if (
        (phase === "opening" && matchesManychatKeyword(text, "Quero receber")) ||
        (phase === "waiting" && matchesManychatKeyword(text, "Já segui"))
      )
        phase = "checking";
      else emit("human", "Direct humano · " + text);
    }
  }
  return result;
}

if (import.meta.main) {
  const [config, catalog, out] = process.argv.slice(2);
  const read = (p) => JSON.parse(readFileSync(p, "utf8").replace(/^\uFEFF/, ""));
  const cfg = read(config),
    rules = read(catalog);
  const esc = (v) =>
    String(v).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const base = [
    [1, "Quero receber"],
    [2, "confirm", false],
    [3, "Já segui"],
    [4, "confirm", true],
    [4, "accepted"],
    [34, "tick"],
  ];
  let valid = 0;
  const cards = rules
    .map((r) => {
      const title = esc(r.id + " · " + r.palavra + " — " + r.tema);
      try {
        validate(cfg, r);
        if (
          rules.filter((x) => x.id === r.id || matchesManychatKeyword(x.palavra, r.palavra))
            .length !== 1
        )
          throw Error("ID ou palavra duplicada");
        const cases = [
          ["Comentário · sem resposta", null],
          ["Direct · resposta livre", "Não achei o PDF"],
          ["Direct · confirmação", "Consegui"],
          ["Direct · ajuda", "Preciso de ajuda"],
          ["Direct · saída", "SAIR"],
        ];
        const content = cases
          .map(([name, reply]) => {
            const trace = preview(
              cfg,
              rules,
              { channel: reply ? "dm" : "comment", text: r.palavra, id: r.id },
              [...base, ...(reply ? [[40, reply]] : []), [154, "tick"]],
            );
            return (
              "<details " +
              (reply ? "" : "open") +
              "><summary>" +
              name +
              "</summary>" +
              trace
                .map(
                  (t) =>
                    "<article><small>+" +
                    t.time +
                    " min</small>" +
                    esc(t.text) +
                    t.buttons
                      .map(
                        (b) =>
                          "<div>" +
                          esc(Array.isArray(b) ? (t.kind === "invite" ? b[0] : b.join(" · ")) : b) +
                          "</div>",
                      )
                      .join("") +
                    "</article>",
                )
                .join("") +
              "</details>"
            );
          })
          .join("");
        valid++;
        return (
          "<details " +
          (r.id === "01" ? "open" : "") +
          "><summary>" +
          title +
          "</summary><p>Catálogo · " +
          (r.liberado === true ? "liberado" : "não liberado") +
          "</p>" +
          content +
          "</details>"
        );
      } catch (e) {
        return "<p>" + title + " · Bloqueado · " + esc(e.message) + "</p>";
      }
    })
    .join("");
  writeFileSync(
    out,
    '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>GMR · Prévia do Direct</title><style>body{background:#090909;color:#fafafa;font:16px/1.5 system-ui;max-width:760px;margin:auto;padding:24px}summary{cursor:pointer;font-weight:650}details,article{background:#171717;border:1px solid #383838;padding:14px;border-radius:14px;margin:12px 0}article{background:#242424}small,div{display:block;color:#ffac67;overflow-wrap:anywhere}div{border-top:1px solid #444;padding:8px 0}p{color:#ccc}</style><h1>GMR · Prévia do Direct</h1><p>Simulação local · nenhum envio. ' +
      valid +
      " de " +
      rules.length +
      " com configuração válida. URLs sem verificação externa. Ofertas em aberto.</p><p>Palavra exata no comentário do Reel ou no Direct da conta. Exemplo com verificação de seguidor, primeira tentativa negativa e segunda confirmada. O relógio começa na entrada. A pergunta vem 30 min após o aceite do guia pela API. O convite vem 120 min após a pergunta.</p>" +
      cards +
      "</html>",
  );
  console.log({ valid, total: rules.length });
}
