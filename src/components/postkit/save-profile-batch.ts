import { supabase } from "../../integrations/supabase/client.ts";
import { type ProfileInput, validateProfiles } from "./profile-batch.ts";

const table = "instagram_profile_drafts";
const bucket = "postkit-media";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const confirmationError = "O salvamento das fichas não foi confirmado. Tente novamente.";
// A retry can reuse an upload acknowledged for the same file and draft in this session.
const stagedPhotos = new WeakMap<File, Set<string>>();

export async function saveProfileBatch(
  workspaceId: string,
  rows: ProfileInput[],
  ids: string[],
): Promise<void> {
  const validation = validateProfiles(rows);
  if (validation) throw new Error(validation);
  for (const [index, { photo }] of rows.entries()) {
    if (photo && (!["image/jpeg", "image/png"].includes(photo.type) || !photo.size)) {
      throw new Error(`Ficha ${index + 1}. Escolha uma foto JPG ou PNG válida.`);
    }
  }
  if (
    !uuid.test(workspaceId) ||
    ids.length !== rows.length ||
    !ids.every((id) => uuid.test(id)) ||
    new Set(ids.map((id) => id.toLowerCase())).size !== ids.length
  ) {
    throw new Error("Não foi possível identificar o lote de fichas. Reabra o formulário.");
  }

  const workspace = workspaceId.toLowerCase();
  const drafts = rows.map((row, index) => {
    const id = ids[index].toLowerCase();
    const extension = row.photo?.type === "image/png" ? "png" : "jpg";
    return {
      id,
      workspace_id: workspace,
      display_name: row.name.trim(),
      handle: row.handle.trim().replace(/^@/, "").toLowerCase(),
      registration_email: row.email.trim(),
      bio: row.bio.trim(),
      photo_path: row.photo ? workspace + "/" + id + "/profile." + extension : null,
    };
  });

  async function readSaved() {
    const result = await supabase
      .from(table)
      .select("id,display_name,handle,registration_email,bio,photo_path")
      .eq("workspace_id", workspace)
      .in(
        "id",
        drafts.map((draft) => draft.id),
      );
    if (result.error) throw new Error(confirmationError);
    return new Map(result.data.map((draft) => [draft.id, draft]));
  }

  let existing: Awaited<ReturnType<typeof readSaved>>;
  try {
    existing = await readSaved();
  } catch {
    throw new Error("Não foi possível verificar as fichas neste espaço. Tente novamente.");
  }

  function matchesSaved(
    draft: (typeof drafts)[number],
    saved: Awaited<ReturnType<typeof readSaved>>,
  ) {
    const current = saved.get(draft.id);
    return (
      current?.display_name === draft.display_name &&
      current.handle === draft.handle &&
      current.registration_email === draft.registration_email &&
      current.bio === draft.bio &&
      current.photo_path === draft.photo_path
    );
  }

  const pending = drafts.filter((draft, index) => {
    if (!existing.has(draft.id)) return true;
    if (!matchesSaved(draft, existing)) {
      throw new Error("Uma ficha deste lote já foi salva com outros dados. Atualize a lista.");
    }
    const photo = rows[index].photo;
    if (photo && draft.photo_path) stagedPhotos.get(photo)?.delete(draft.photo_path);
    return false;
  });
  if (pending.length === 0) return;

  const photos = supabase.storage.from(bucket);
  const uploaded = new Map<string, File>();
  const reused = new Map<string, File>();
  function keepForRetry(entries: Map<string, File>) {
    for (const [path, file] of entries) {
      const paths = stagedPhotos.get(file) ?? new Set<string>();
      paths.add(path);
      stagedPhotos.set(file, paths);
    }
  }

  async function cleanUnreferenced() {
    // A prior write may still be resolving, so leave its photos available for confirmation.
    keepForRetry(reused);
    if (!uploaded.size) return;
    try {
      const saved = await readSaved();
      const referenced = new Set(Array.from(saved.values(), (draft) => draft.photo_path));
      const unreferenced = Array.from(uploaded.keys()).filter((path) => !referenced.has(path));
      if (!unreferenced.length) return;
      await photos.remove(unreferenced);
    } catch {
      // A missing confirmation is not proof that a photo can be removed.
    }
  }

  const pendingIds = new Set(pending.map((draft) => draft.id));
  try {
    for (const [index, draft] of drafts.entries()) {
      const photo = rows[index].photo;
      if (!photo || !draft.photo_path || !pendingIds.has(draft.id)) continue;
      if (stagedPhotos.get(photo)?.delete(draft.photo_path)) {
        reused.set(draft.photo_path, photo);
      } else {
        const { error } = await photos.upload(draft.photo_path, photo, {
          contentType: photo.type,
          upsert: false,
        });
        if (error) throw error;
        uploaded.set(draft.photo_path, photo);
      }
    }
  } catch {
    await cleanUnreferenced();
    throw new Error("Não foi possível enviar uma das fotos. Confira o arquivo e tente novamente.");
  }

  const result = await Promise.resolve(
    supabase.from(table).upsert(pending, { onConflict: "id", ignoreDuplicates: true }).select("id"),
  ).catch(() => {
    keepForRetry(uploaded);
    keepForRetry(reused);
    throw new Error(confirmationError);
  });
  if (result.error) {
    const { code, message } = result.error;
    // A database rejection is definitive. A network failure may hide a committed write.
    if (/^(22|23|42)[0-9A-Z]{3}$/.test(code)) await cleanUnreferenced();
    else {
      keepForRetry(uploaded);
      keepForRetry(reused);
    }
    if (code === "23505") {
      throw new Error(
        message.includes("instagram_profile_drafts_workspace_email")
          ? "Um dos e-mails já está em outra ficha neste espaço."
          : "Um dos nomes de usuário já está em outra ficha neste espaço.",
      );
    }
    if (code === "42501") throw new Error("Sua conta não tem permissão para salvar neste espaço.");
    throw new Error(confirmationError);
  }
  if (result.data.length !== pending.length) {
    const saved = await readSaved().catch(() => {
      keepForRetry(uploaded);
      keepForRetry(reused);
      throw new Error(confirmationError);
    });
    if (!pending.every((draft) => matchesSaved(draft, saved))) {
      await cleanUnreferenced();
      throw new Error(confirmationError);
    }
  }
}
