export type ProfileInput = {
  name: string;
  handle: string;
  bio: string;
  email: string;
  photo: File | null;
};

const concepts = [
  { name: "Trilha", intro: "Ideias práticas para começar", separator: "em" },
  { name: "Oficina", intro: "Experiências e ferramentas para explorar", separator: "" },
  { name: "Ponto", intro: "Referências e descobertas sobre", separator: "" },
  { name: "Caderno", intro: "Anotações e exemplos sobre", separator: "" },
  { name: "Farol", intro: "Orientações para avançar em", separator: "" },
  { name: "Quintal", intro: "Um espaço para experimentar", separator: "" },
];

function clip(value: string, max: number): string {
  const characters = Array.from(value);
  if (characters.length <= max) return value;
  return characters.slice(0, max).join("").trimEnd();
}

function clean(value: string): string {
  return value.replaceAll("\u0000", " ").replace(/\s+/g, " ").trim();
}

function slug(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

export function suggestProfiles(
  count: number,
  prefix: string,
  topic: string,
  variant = 0,
): ProfileInput[] {
  const brandPrefix = clip(clean(prefix), 24);
  const niche = clip(clean(topic), 30);
  const subject = clean(topic) || "projetos criativos";
  const size = Number.isFinite(count) ? Math.max(1, Math.min(3, Math.trunc(count))) : 1;

  const rotation = Number.isFinite(variant) ? Math.trunc(variant) % concepts.length : 0;
  const start = ((rotation + concepts.length) * size) % concepts.length;
  return Array.from({ length: size }, (_, index) => {
    const concept = concepts[(start + index) % concepts.length];
    const label = slug(concept.name);
    const brandSlug = slug(brandPrefix);
    const nicheSlug = slug(niche);
    const stem = [brandSlug.slice(0, 10), label, nicheSlug.slice(0, 11)]
      .filter(Boolean)
      .join("_")
      .replace(/_+/g, "_")
      .replace(/_$/, "");

    return {
      name: [brandPrefix, concept.name, niche].filter(Boolean).join(" "),
      handle: stem,
      bio: [concept.intro, concept.separator, clip(subject, 95)].filter(Boolean).join(" ") + ".",
      email: "",
      photo: null,
    };
  });
}

export function validateProfiles(rows: ProfileInput[]): string | null {
  if (rows.length < 1 || rows.length > 3) return "Prepare de 1 a 3 fichas por vez.";

  const handles = new Set<string>();
  const emails = new Set<string>();
  for (const [index, row] of rows.entries()) {
    const label = `Ficha ${index + 1}.`;
    const name = row.name.trim();
    const handle = row.handle.trim().replace(/^@/, "").toLowerCase();
    const email = row.email.trim().toLowerCase();
    const bio = row.bio.trim();

    if (!name || Array.from(name).length > 64 || name.includes("\u0000"))
      return `${label} Informe um nome válido com até 64 caracteres.`;
    if (!/^[a-z0-9._]{1,30}$/.test(handle))
      return `${label} Use até 30 letras sem acento, números, pontos ou sublinhados no @.`;
    if (handles.has(handle)) return `${label} Escolha um @ diferente para cada ficha.`;
    if (Array.from(bio).length > 150 || bio.includes("\u0000"))
      return `${label} Use até 150 caracteres válidos na bio.`;
    if (!email) return `${label} Informe o e-mail de cadastro.`;
    if (
      email.includes("\u0000") ||
      Array.from(email).length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)
    )
      return `${label} Informe um e-mail de cadastro válido.`;
    if (emails.has(email)) return `${label} Use um e-mail diferente para cada ficha.`;

    handles.add(handle);
    emails.add(email);
  }
  return null;
}
