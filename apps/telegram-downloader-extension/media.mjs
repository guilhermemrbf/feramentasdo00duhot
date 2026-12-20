export const labels = {
  video: "Vídeos", photo: "Fotos", animation: "Animações", audio: "Áudios",
  voice: "Mensagens de voz", sticker: "Figurinhas", document: "Documentos",
};

const folders = {
  video_files: "video", photos: "photo", animations: "animation", audio_files: "audio",
  voice_messages: "voice", round_video_messages: "video", video_messages: "video",
  stickers: "sticker", files: "document",
};
const formats = {
  video: /\.(mp4|m4v|webm|mov|mkv|avi|mpeg|mpg|3gp|ts|flv)$/i,
  photo: /\.(jpg|jpeg|png|webp|heic|heif|avif|bmp|tiff?)$/i,
  animation: /\.gif$/i,
  audio: /\.(ogg|oga|opus|mp3|m4a|wav|flac|aac|amr|wma)$/i,
};

export function classify(file, parents) {
  if (/^\.|_thumb\.[^.]+$/i.test(file.name)) return null;
  const folder = parents.findLast((part) => Object.hasOwn(folders, part.toLowerCase()));
  const expected = folder && folders[folder.toLowerCase()];
  if (expected === "document") return Object.keys(formats).find((type) => formats[type].test(file.name)) || expected;
  return expected || null;
}

function safeSegment(name) {
  const safe = name.replace(/[\\/\x00-\x1f<>:"|?*]/g, "_").replace(/^[. ]+|[. ]+$/g, "").slice(0, 140);
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(safe) ? "_" + safe : safe || "arquivo";
}

export async function readExport(root, signal) {
  const entries = [];
  const names = new Set();
  function add(handle, parents) {
    const type = root.individual ? Object.keys(formats).find(k => formats[k].test(handle.name) && !handle.name.startsWith(".")) : classify(handle, [root.name, ...parents]);
    if (!type) return;
    const destination = [labels[type], ...parents.filter((part) => !Object.hasOwn(folders, part.toLowerCase())).map(safeSegment)].join("/");
    const name = safeSegment(handle.name);
    let entry = destination + "/" + name;
    for (let copy = 2; names.has(entry.toLowerCase()); copy++) entry = destination + "/" + copy + "-" + name;
    names.add(entry.toLowerCase());
    entries.push({ handle, type, entry });
  }
  async function visit(folder, parents) {
    for await (const handle of folder.values()) {
      signal?.throwIfAborted();
      if (handle.kind === "directory") {
        await visit(handle, [...parents, handle.name]);
        continue;
      }
      add(handle, parents);
    }
  }
  if (root.files) {
    for (const file of root.files) {
      signal?.throwIfAborted();
      const parents = file.webkitRelativePath.split("/").slice(1, -1);
      add({ name: file.name, getFile: async () => file }, parents);
    }
  } else {
    await visit(root, []);
  }
  return entries;
}
