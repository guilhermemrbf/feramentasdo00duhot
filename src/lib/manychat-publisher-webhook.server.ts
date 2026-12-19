import { runManychatStep } from "./manychat-engine.server.ts";

type Rpc = Parameters<typeof runManychatStep>[0];
type Send = Parameters<typeof runManychatStep>[1];

export function saveAndProcessPublisherEvents<Event extends { account: string }>(
  save: (events: Event[], publisher: boolean) => Promise<void>,
  findConnection: (accounts: string[]) => Promise<string | null>,
  rpc: Rpc,
  send: Send,
  onError: () => void,
) {
  return async (events: Event[], publisher: boolean) => {
    await save(events, publisher);
    if (!publisher || !events.length) return;
    try {
      if (!(await findConnection([...new Set(events.map(({ account }) => account))]))) return;
      await runManychatStep(rpc, send);
    } catch {
      // Persistence already succeeded. The regular worker can claim remaining events.
      onError();
    }
  };
}
