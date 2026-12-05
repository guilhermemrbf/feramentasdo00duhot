export const hostedUploadLimit = 4 * 1024 * 1024;

export const ACCEPTED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
export const ACCEPTED_VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];
export const ACCEPTED_MEDIA_TYPES = [...ACCEPTED_IMAGE_TYPES, ...ACCEPTED_VIDEO_TYPES];

export function acceptsUpload(type: string, bytes: Uint8Array) {
  const starts = (...signature: number[]) => signature.every((byte, i) => bytes[i] === byte);
  const part = (start: number, end: number) => new TextDecoder().decode(bytes.slice(start, end));
  switch (type) {
    case "image/png": return starts(137, 80, 78, 71, 13, 10, 26, 10);
    case "image/jpeg": return starts(255, 216, 255);
    case "image/gif": return ["GIF87a", "GIF89a"].includes(part(0, 6));
    case "image/webp": return part(0, 4) === "RIFF" && part(8, 12) === "WEBP";
    case "video/webm": return starts(26, 69, 223, 163);
    case "video/mp4":
    case "video/quicktime": return bytes.length >= 12 && part(4, 8) === "ftyp";
    default: return false;
  }
}
