/** Collapse a burst of realtime messages into one read, with one trailing read if data changed. */
export function createCoalescedRefresh(task: () => Promise<void>, delay = 300) {
  let running: Promise<void> | null = null;
  let requested = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    requested = true;
    if (running) return running;
    running = (async () => {
      while (requested) {
        requested = false;
        await task();
      }
    })().finally(() => { running = null; });
    return running;
  };
  return {
    run,
    schedule() {
      // Do not reset the clock on each message: a continuously busy bar still refreshes.
      if (timer) return;
      timer = setTimeout(() => { timer = undefined; void run().catch(() => undefined); }, delay);
    },
    cancelPending() { clearTimeout(timer); timer = undefined; requested = false; },
  };
}

/** Keep only tickets currently in a delivery animation; the rest of the queue stays live. */
export function mergeHeldTickets<T extends { request_id: string; created_at?: string }>(next: T[], current: T[], held: Set<string>) {
  const byId = new Map(next.map((ticket) => [ticket.request_id, ticket]));
  for (const ticket of current) if (held.has(ticket.request_id)) byId.set(ticket.request_id, ticket);
  return [...byId.values()].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? '') || a.request_id.localeCompare(b.request_id));
}
