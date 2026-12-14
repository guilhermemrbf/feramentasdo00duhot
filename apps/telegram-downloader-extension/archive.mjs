import { BlobReader, ZipReader, ZipWriter } from "@zip.js/zip.js";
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

export async function saveBatch(destination, batch, source, signal, progress = () => {}, onVerify) {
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
  } catch (error) {
    await sink.abort(error).catch(() => {});
    throw error;
  } finally {
    sink.releaseLock();
  }
  await verify();
  const verified = await verifyBatch(await destination.getFile(), batch, signal, onVerify);
  await verify();
  return verified;
}

// Read back the saved file in chunks. This verifies the index, not Telegram pagination.
export async function verifyBatch(blob, batch, signal, progress = () => {}) {
  signal.throwIfAborted();
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers:false });
  const failed = () => new Error("O ZIP salvo não corresponde à lista de mídias.");
  let count = 0;
  try {
    for await (const entry of reader.getEntriesGenerator({signal})) {
      signal.throwIfAborted();
      const expected = batch.files[count];
      if (!expected || entry.directory || entry.encrypted || entry.filename !== expected.entry ||
          entry.uncompressedSize !== expected.size || entry.compressionMethod !== 0) throw failed();
      let size = 0;
      await entry.getData(new WritableStream({
        write(chunk) {
          size += chunk.byteLength;
          if (size > expected.size) throw failed();
        },
      }), { checkSignature:true, signal });
      if (size !== expected.size) throw failed();
      progress(++count, batch.files.length);
    }
    signal.throwIfAborted();
    if (!count || count !== batch.files.length) throw failed();
    return count;
  } finally {
    await reader.close();
  }
}
