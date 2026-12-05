import { createHash } from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";
import { acceptsUpload, hostedUploadLimit } from "@/lib/hosted-upload";

export const uploadHostedMedia = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator((input: unknown) => {
    if (!(input instanceof FormData)) throw new Error("Selecione um arquivo.");
    const file = input.get("file");
    if (!(file instanceof File) || file.size === 0 || file.size > hostedUploadLimit)
      throw new Error("Envie um arquivo entre 1 byte e 4 MB.");
    return file;
  })
  .handler(async ({ data: file }) => {
    if (!acceptsUpload(file.type, new Uint8Array(await file.slice(0, 16).arrayBuffer())))
      throw new Error("O conteúdo do arquivo não corresponde a um formato aceito.");
    const cloud = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const secret = process.env.CLOUDINARY_API_SECRET;
    if (!cloud || !/^[a-zA-Z0-9_-]+$/.test(cloud) || !apiKey || !secret)
      throw new Error("O envio de novos arquivos está indisponível enquanto a hospedagem é configurada.");
    const timestamp = String(Math.floor(Date.now() / 1000));
    const payload = new FormData();
    payload.set("file", file);
    payload.set("api_key", apiKey);
    payload.set("timestamp", timestamp);
    payload.set("signature", createHash("sha256").update("timestamp=" + timestamp + secret).digest("hex"));
    const resource = file.type.startsWith("video/") ? "video" : "image";
    const response = await fetch("https://api.cloudinary.com/v1_1/" + cloud + "/" + resource + "/upload", {
      method: "POST",
      body: payload,
      signal: AbortSignal.timeout(30_000),
      redirect: "error",
    });
    if (!response.ok) throw new Error("A hospedagem recusou o arquivo. Tente novamente.");
    const { secure_url: url } = (await response.json()) as { secure_url?: string };
    if (!url || new URL(url).origin !== "https://res.cloudinary.com")
      throw new Error("A hospedagem não retornou um endereço válido.");
    return url;
  });
