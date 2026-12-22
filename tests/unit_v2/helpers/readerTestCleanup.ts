// One owner for timeout teardown and late async continuations. Cancellation
// happens immediately; restoration happens exactly once, after the task drains.
export function readerTestCleanup(cancel: () => void, drain: () => Promise<unknown>, restore: () => void) {
  let completion: Promise<void> | undefined;
  return () => {
    if (!completion) {
      // Install the promise before callbacks run, so re-entry shares ownership.
      completion = Promise.resolve().then(async () => {
        try { await drain(); } finally { restore(); }
      });
      cancel();
    }
    return completion;
  };
}
