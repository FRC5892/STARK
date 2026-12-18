const readinessCacheMs = 5000;
const readinessTimeoutMs = 4000;

export function createReadinessCheck(
  checkDatabase: () => Promise<void>,
  options: { now?: () => number; cacheMs?: number; timeoutMs?: number } = {},
) {
  const { now = () => performance.now(), cacheMs = readinessCacheMs, timeoutMs = readinessTimeoutMs } = options;
  let last: { ready: boolean; expiresAt: number } | undefined;
  let pending: Promise<boolean> | undefined;

  return () => {
    if (last && now() < last.expiresAt) return Promise.resolve(last.ready);
    if (pending) return pending;

    const operation = Promise.resolve().then(checkDatabase).then(() => true, () => false);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<boolean>(resolve => {
      timer = setTimeout(() => resolve(false), timeoutMs);
      timer.unref();
    });
    const response = Promise.race([operation, deadline]).then(ready => {
      last = { ready, expiresAt: now() + cacheMs };
      return ready;
    });
    pending = response;

    // A deadline bounds the HTTP wait, not the database operation. Keep sharing
    // this unavailable result until the original operation actually settles.
    void Promise.all([operation, response]).then(() => {
      clearTimeout(timer);
      pending = undefined;
    });
    return response;
  };
}
