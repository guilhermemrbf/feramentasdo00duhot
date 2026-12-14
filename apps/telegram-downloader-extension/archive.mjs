import { ZipWriter } from "@zip.js/zip.js";
import { checkOrigin } from "./web.mjs";

async function openOriginal(source, item, verify, signal) {
  for (let attempt = 0; ; attempt++) {
    await verify();
    try {
      const file = await source.open(item, signal);
      if (file.permission !== "allowed") {
        await file.stream?.cancel();
        throw new Error("A permissão para salvar mudou.");
      }
      return file.stream;
    } catch (error) {
      if (!error.transient || attempt >= 2 || signal.aborted) throw error;
      await new Promise(resolve => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
}

export async function saveBatch(destination, batch, source, signal, progress = () => {}) {
  const { origin, files } = batch;
  if (!files.length) throw new Error("Nenhuma mídia disponível.");
  const verify = () => checkOrigin(source, origin, signal);
  await verify();
  const sink = (await destination.createWritable()).getWriter();
  try {
    const output = new WritableStream({ write: chunk => sink.write(chunk) });
    const zip = new ZipWriter(output, {
      level: 0, useWebWorkers: false, zip64: true, bufferedWrite: false,
    });
    let count = 0;
    for (const item of files) {
      const input = await openOriginal(source, item, verify, signal);
      let length = 0;
      const checked = input.pipeThrough(new TransformStream({
        async transform(chunk, stream) {
          await verify();
          length += chunk.byteLength;
          if (length > item.size) throw new Error("Tamanho divergente em " + item.entry);
          stream.enqueue(chunk);
        },
        flush() {
          if (length !== item.size) throw new Error("Arquivo incompleto em " + item.entry);
        },
      }), { signal });
      await zip.add(item.entry, checked, { signal });
      progress(++count, files.length);
    }
    await zip.close();
    await verify();
    await sink.close();
    return count;
  } catch (error) {
    await sink.abort(error).catch(() => {});
    throw error;
  } finally {
    sink.releaseLock();
  }
}
