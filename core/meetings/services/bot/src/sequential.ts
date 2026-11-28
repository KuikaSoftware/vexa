/**
 * Runs the calls of an async function one after another, in call order. A call that fails does not
 * hold up the ones after it; its own caller still sees the failure.
 *
 * `cancel()` drops every call that has not started yet (each resolves without running): a speaker
 * told to stop (barge-in) must not go on with the sentences queued behind the one it was cut off in.
 *
 * Node-only, no imports → gate:isolation-clean.
 */
export interface Sequential<A extends unknown[]> {
  (...args: A): Promise<void>;
  /** Drop the queued calls that have not started; the running one is the caller's to stop. */
  cancel(): void;
}

export function sequential<A extends unknown[]>(fn: (...args: A) => Promise<void>): Sequential<A> {
  let tail: Promise<void> = Promise.resolve();
  let generation = 0;
  const run = ((...args: A): Promise<void> => {
    const mine = generation;
    const next = tail.then(() => (mine === generation ? fn(...args) : undefined));
    tail = next.catch(() => { /* the caller of this run handles it */ });
    return next;
  }) as Sequential<A>;
  run.cancel = () => { generation++; };
  return run;
}
