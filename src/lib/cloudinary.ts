import { uploadHostedMedia } from "@/lib/api/hosted-upload.functions";
import { ACCEPTED_MEDIA_TYPES, hostedUploadLimit } from "@/lib/hosted-upload";

export { ACCEPTED_IMAGE_TYPES, ACCEPTED_VIDEO_TYPES, ACCEPTED_MEDIA_TYPES } from "@/lib/hosted-upload";

export async function uploadToCloudinary(
  file: File,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  signal?.throwIfAborted();
  if (!file.size || file.size > hostedUploadLimit) throw new Error("Envie um arquivo de até 4 MB.");
  if (!ACCEPTED_MEDIA_TYPES.includes(file.type)) throw new Error("Formato inválido.");
  const data = new FormData();
  data.set("file", file);
  onProgress?.(0);
  const url = await uploadHostedMedia({ data, signal });
  onProgress?.(100);
  return url;
}
