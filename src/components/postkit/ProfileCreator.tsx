import { useState, useEffect, useRef } from "react";
import {
  Minus,
  Plus,
  Camera,
  Shuffle,
  Instagram,
  Check,
  AtSign,
  ArrowRight,
  LoaderCircle,
} from "lucide-react";
import { suggestProfiles, validateProfiles, type ProfileInput } from "./profile-batch";
import { saveProfileBatch } from "./save-profile-batch";
import "./profile-creator.css";

const empty = (): ProfileInput[] =>
  Array.from({ length: 3 }, () => ({ name: "", handle: "", email: "", bio: "", photo: null }));
export function ProfileCreator({
  workspaceId,
  requirePlan,
  onSaved,
}: {
  workspaceId: string;
  requirePlan: () => boolean;
  onSaved: (count: number) => void;
}) {
  const [rows, setRows] = useState(empty);
  const [count, size] = useState(1);
  const [current, select] = useState(0);
  const [topic, setTopic] = useState("");
  const [prefix, setPrefix] = useState("");
  const [custom, mode] = useState(false);
  const [photo, preview] = useState("");
  const [error, warn] = useState("");
  const [busy, setBusy] = useState(false);
  const ids = useRef<string[]>([]);
  const variant = useRef<number | null>(null);
  const upload = useRef<HTMLInputElement>(null);
  const row = rows[current];
  const batch = rows.slice(0, count);
  useEffect(() => {
    const url = row.photo ? URL.createObjectURL(row.photo) : "";
    preview(url);
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [row.photo]);
  function change(p: Partial<ProfileInput>) {
    warn("");
    setRows(rows.map((r, i) => (i === current ? { ...r, ...p } : r)));
  }
  function suggest() {
    if (custom && !prefix.trim()) return warn("Digite o prefixo da sua marca.");
    if (
      batch.some((r) => r.name || r.handle || r.bio) &&
      !window.confirm(
        "Substituir os nomes, usuários e bios deste lote? Fotos e e-mails serão mantidos.",
      )
    )
      return;
    variant.current ??= Math.floor(Math.random() * 6);
    const ideas = suggestProfiles(count, custom ? prefix : "", topic, variant.current++);
    setRows(rows.map((r, i) => (ideas[i] ? { ...ideas[i], email: r.email, photo: r.photo } : r)));
    warn("");
  }
  async function save() {
    if (busy || !requirePlan()) return;
    const issue = validateProfiles(batch);
    if (issue) {
      const index = Number(issue.match(/Ficha (\d)/)?.[1]);
      if (index) select(index - 1);
      warn(issue);
      return;
    }
    setBusy(true);
    warn("");
    try {
      if (!ids.current.length) ids.current = rows.map(() => crypto.randomUUID());
      await saveProfileBatch(workspaceId, batch, ids.current.slice(0, count));
      ids.current = [];
      setRows(empty());
      select(0);
      size(1);
      onSaved(count);
    } catch (e) {
      warn(e instanceof Error ? e.message : "Não foi possível salvar. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mf-creator">
      <fieldset disabled={busy}>
        <div className="mc-layout">
          <section className="mc-box">
            <div className="mc-flex">
              <h2>Identidade dos perfis</h2>
              <div className="mc-step">
                <button
                  type="button"
                  aria-label="Reduzir lote"
                  disabled={count === 1}
                  onClick={() => {
                    size(count - 1);
                    select(Math.min(current, count - 2));
                    warn("");
                  }}
                >
                  <Minus size={16} />
                </button>
                <strong>
                  {count} {count === 1 ? "perfil" : "perfis"}
                </strong>
                <button
                  type="button"
                  aria-label="Aumentar lote"
                  disabled={count === 3}
                  onClick={() => size(count + 1)}
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>
            <div className="mc-segment">
              {["Aleatório", "Prefixo"].map((m, i) => (
                <button
                  type="button"
                  key={m}
                  aria-pressed={custom === !!i}
                  onClick={() => {
                    mode(!!i);
                    warn("");
                  }}
                >
                  {m}
                </button>
              ))}
            </div>
            <div className="mc-suggest">
              {custom && (
                <label>
                  Prefixo
                  <input
                    placeholder="Sua marca"
                    value={prefix}
                    maxLength={24}
                    onChange={(e) => setPrefix(e.target.value)}
                  />
                </label>
              )}
              <label>
                Assunto do perfil
                <input
                  value={topic}
                  placeholder="Ex. marketing digital"
                  maxLength={30}
                  onChange={(e) => setTopic(e.target.value)}
                />
              </label>
              <button type="button" onClick={suggest}>
                <Shuffle size={15} />
                Gerar sugestões
              </button>
            </div>
            <div className="mc-tabs">
              {batch.map((r, i) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={current === i}
                  onClick={() => {
                    select(i);
                    warn("");
                  }}
                >
                  Perfil {i + 1}
                  {!validateProfiles([r]) && <Check size={14} />}
                </button>
              ))}
            </div>
            <div className="mc-fields">
              <label>
                Nome de exibição
                <input
                  value={row.name}
                  placeholder="Nome do perfil"
                  maxLength={64}
                  onChange={(e) => change({ name: e.target.value })}
                />
              </label>
              <label>
                Nome de usuário
                <span className="mc-at">
                  <AtSign size={15} />
                  <input
                    value={row.handle}
                    autoCapitalize="off"
                    spellCheck={false}
                    placeholder="seu_perfil"
                    maxLength={30}
                    onChange={(e) =>
                      change({ handle: e.target.value.replace(/^@/, "").toLowerCase() })
                    }
                  />
                </span>
              </label>
            </div>
            <label>
              E-mail de cadastro
              <input
                type="email"
                autoComplete="off"
                value={row.email}
                placeholder="voce@exemplo.com"
                maxLength={254}
                onChange={(e) => change({ email: e.target.value })}
              />
            </label>
            <small>Use um e-mail diferente para cada perfil, com acesso à caixa de entrada.</small>
            <label>
              Bio <span className="mc-counter">{Array.from(row.bio).length}/150</span>
              <textarea
                rows={3}
                value={row.bio}
                placeholder="O que as pessoas vão encontrar aqui?"
                onChange={(e) => change({ bio: Array.from(e.target.value).slice(0, 150).join("") })}
              />
            </label>
          </section>
          <aside>
            <div className="mc-box mc-preview">
              <div className="mc-flex">
                <strong>Prévia do perfil</strong>
                <Instagram size={19} />
              </div>
              <button
                type="button"
                aria-label="Escolher foto"
                className="mc-avatar"
                onClick={() => upload.current?.click()}
              >
                {photo ? (
                  <img src={photo} alt="Foto do perfil" />
                ) : (
                  <span>{row.name.trim().slice(0, 1).toUpperCase() || <Camera size={34} />}</span>
                )}
                <i>
                  <Plus size={16} />
                </i>
              </button>
              <input
                hidden
                type="file"
                ref={upload}
                accept="image/png,image/jpeg"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  if (
                    !["image/jpeg", "image/png"].includes(file.type) ||
                    !file.size ||
                    file.size > 2 * 1024 * 1024
                  )
                    return warn("Escolha uma foto JPG ou PNG de até 2 MB.");
                  change({ photo: file });
                }}
              />
              <h3>{row.name || "Nome do perfil"}</h3>
              <b>@{row.handle || "seu_perfil"}</b>
              <p>{row.bio || "Sua bio vai aparecer aqui."}</p>
              <button
                type="button"
                onClick={() => (row.photo ? change({ photo: null }) : upload.current?.click())}
              >
                {row.photo ? "Remover foto" : "Adicionar foto"}
              </button>
            </div>
            <div className="mc-box mc-save">
              <strong>
                {batch.filter((r) => !validateProfiles([r])).length} de {count}{" "}
                {count === 1 ? "ficha preenchida" : "fichas preenchidas"}
              </strong>
              <p>
                Salve os dados aqui. Depois, confirme o @ e conclua o cadastro no Instagram. Volte
                para conectar a conta pela Meta.
              </p>
              {error && <p role="alert">{error}</p>}
              <button type="button" onClick={() => void save()}>
                {busy ? "Salvando…" : count === 1 ? "Salvar perfil" : "Salvar " + count + " perfis"}
                {busy ? (
                  <LoaderCircle className="animate-spin" size={17} />
                ) : (
                  <ArrowRight size={17} />
                )}
              </button>
            </div>
          </aside>
        </div>
      </fieldset>
    </div>
  );
}
