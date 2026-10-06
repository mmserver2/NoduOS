export function createSingleFlight<T>(operation: () => Promise<T>) {
  let pending: Promise<T> | null = null;
  return {
    run(): Promise<T> {
      if (!pending) pending = Promise.resolve().then(operation).finally(() => { pending = null; });
      return pending;
    },
    pending(): Promise<T> | null { return pending; },
  };
}
