// Sources persist events with unique keys. Serialize only the queue drains,
// never wait for an unrelated API lookup before claiming a fresh event.
export async function fastLane(
  sources: Array<() => Promise<number>>,
  drain: () => Promise<void>,
) {
  let tail = Promise.resolve();
  const results = await Promise.allSettled(sources.map(async read => {
    const count = await read();
    if (count > 0) {
      tail = tail.then(drain);
      await tail;
    }
    return count;
  }));
  await tail;
  return results;
}
