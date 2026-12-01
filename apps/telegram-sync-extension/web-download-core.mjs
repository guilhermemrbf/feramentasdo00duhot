export function categoryFor(tokens) {
  const classes = tokens.join(" ").toLowerCase();
  if (/voice|round-video/.test(classes)) return "voice";
  if (/sticker/.test(classes)) return "sticker";
  if (/animation|animated|gif/.test(classes)) return "animation";
  if (/audio|music/.test(classes)) return "audio";
  if (/video/.test(classes)) return "video";
  if (/photo|image|album/.test(classes)) return "photo";
  if (/document|(^|\s)file([_-]|\s|$)/.test(classes)) return "document";
  return "other";
}

export function isDownloadAction(label) {
  const text = label.trim();
  return /^(baixar|download|descargar|télécharger|herunterladen|скачать|salvar arquivo)(?:\s|$)/i.test(text) &&
    !/cancel|annul|abbrech|отмен/i.test(text);
}
