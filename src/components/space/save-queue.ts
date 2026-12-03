/**
 * Runs `task` after `chain`. A task that throws, at any point, goes to `onError` and the returned chain still resolves,
 * so one failed request never stops the saves queued behind it.
 */
export function enqueue(chain: Promise<void>, task: () => Promise<void>, onError: (error: unknown) => void): Promise<void> {
  return chain.then(task).catch(onError);
}
