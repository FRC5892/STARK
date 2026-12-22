import { logReadinessFailure, logReadinessRecovery } from './server-log.js';

const readinessCacheMs = 5000;
const readinessTimeoutMs = 4000;

export function createReadinessCheck(
  checkDatabase: () => Promise<void>,
  options: { now?: () => number; cacheMs?: number; timeoutMs?: number } = {},
) {
  const { now = () => performance.now(), cacheMs = readinessCacheMs, timeoutMs = readinessTimeoutMs } = options;
  let last: { ready: boolean; expiresAt: number } | undefined;
  let pending: Promise<boolean> | undefined;
  let previouslyUnavailable = false;

  return () => {
    if (last && now() < last.expiresAt) return Promise.resolve(last.ready);
    if (pending) return pending;

    const started = now();
    type Outcome = { kind: 'ready' } | { kind: 'database_error'; error: unknown } | { kind: 'timeout' };
    const operation = Promise.resolve().then(checkDatabase).then<Outcome, Outcome>(
      () => ({ kind: 'ready' }), error => ({ kind: 'database_error', error }),
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<Outcome>(resolve => {
      timer = setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs);
      timer.unref();
    });
    const response = Promise.race([operation, deadline]).then(outcome => {
      const ready = outcome.kind === 'ready';
      const elapsedMs = Math.max(0, Math.round(now() - started));
      if (outcome.kind === 'database_error') logReadinessFailure(outcome.kind, elapsedMs, outcome.error);
      else if (outcome.kind === 'timeout') logReadinessFailure(outcome.kind, elapsedMs);
      else if (previouslyUnavailable) logReadinessRecovery(elapsedMs);
      previouslyUnavailable = !ready;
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
