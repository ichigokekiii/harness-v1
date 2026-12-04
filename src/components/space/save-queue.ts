/**
 * Runs `task` after `chain`. A task that throws, at any point, goes to `onError` and the returned chain still resolves,
 * so one failed request never stops the saves queued behind it.
 */
export function enqueue(chain: Promise<void>, task: () => Promise<void>, onError: (error: unknown) => void): Promise<void> {
  return chain.then(task).catch(onError);
}

const flushers = new Set<() => Promise<void>>();

/** Registers what to run to send this board's pending edit. Returns the function that takes it back (call it on unmount). */
export function onFlush(flush: () => Promise<void>): () => void {
  flushers.add(flush);
  return () => {
    flushers.delete(flush);
  };
}

/** Sends every pending edit and waits until it has gone out. Leaving the app (signing out) calls this first, while the session still works. */
export async function flushPendingSaves(): Promise<void> {
  await Promise.all([...flushers].map((flush) => flush()));
}
