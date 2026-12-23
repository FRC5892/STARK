import type { ErrorRequestHandler, Request } from 'express';

// Only emit codes we explicitly understand. Error messages, stacks, SQL,
// request URLs, bodies, headers and arbitrary provider fields are never logged.
const safeCodes = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN',
  'EHOSTUNREACH', 'ENETUNREACH', '08001', '08003', '08006', '08004', '08000',
  '28P01', '28000', '3D000', '42P01', '42703', '23505', '23503', '23502',
  '40001', '40P01', '53300', '57014', '57P01', '57P02', '57P03',
  'P1000', 'P1001', 'P1002', 'P1008', 'P1017', 'P2024',
]);

function errorDetails(error: unknown) {
  const errorType = error instanceof TypeError ? 'TypeError'
    : error instanceof RangeError ? 'RangeError'
    : error instanceof SyntaxError ? 'SyntaxError'
    : error instanceof Error ? 'Error' : 'unknown';
  // Drivers may wrap a network or PostgreSQL error in a cause. Bound the
  // traversal and never serialize the error object itself.
  let current = error;
  try {
    for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth++) {
      const { code, cause } = current as { code?: unknown; cause?: unknown };
      if (typeof code === 'string' && safeCodes.has(code)) return { errorType, code };
      current = cause;
    }
  } catch { /* A thrown object need not have safe property accessors. */ }
  return { errorType };
}

type ServerErrorEvent = 'session_pool_failed' | 'session_store_failed' | 'shutdown_failed' | 'test_receipt_cleanup_failed';

export function logServerError(event: ServerErrorEvent, error: unknown) {
  console.error(JSON.stringify({ level: 'error', event, ...errorDetails(error) }));
}

export function logReadinessFailure(reason: 'database_error' | 'timeout', elapsedMs: number, error?: unknown) {
  console.error(JSON.stringify({
    level: 'error', event: 'readiness_failed', reason, elapsedMs,
    ...(reason === 'database_error' ? errorDetails(error) : {}),
  }));
}

export function logReadinessRecovery(elapsedMs: number) {
  console.info(JSON.stringify({ level: 'info', event: 'readiness_recovered', elapsedMs }));
}

// Return fixed operation names, never a URL or a user-controlled route segment.
const areas = [
  ['/api/v1/admin/students/import', 'roster_import'],
  ['/api/v1/admin/students/export.csv', 'roster_export'],
  ['/api/v1/admin/attendance/reports/export', 'hours_export'],
  ['/api/v1/admin/attendance/reports', 'hours'],
  ['/api/v1/admin/attendance/reviews', 'pending'],
  ['/api/v1/admin/integrations', 'integration'],
  ['/api/v1/admin/students', 'students'],
  ['/api/v1/admin/enrollment', 'enrollment_admin'],
  ['/api/v1/admin/kiosks', 'kiosks'],
  ['/api/v1/admin', 'admin'],
  ['/api/v1/auth', 'auth'],
  ['/api/v1/enrollment', 'enrollment'],
  ['/api/v1/kiosk', 'kiosk'],
  ['/api', 'api'],
] as const;

function requestArea(req: Request) {
  const path = (req.originalUrl.split('?', 1)[0] ?? '').toLowerCase();
  return areas.find(([prefix]) => path === prefix || path.startsWith(prefix + '/'))?.[1] ?? 'web';
}

export function requestErrors(status: 500 | 503, forwardAfterHeaders = false): ErrorRequestHandler {
  return (error: unknown, req, res, next) => {
    // The outer handler logs once when an inner router has already sent headers.
    if (res.headersSent && forwardAfterHeaders) { next(error); return; }
    const type = error && typeof error === 'object' ? (error as { type?: unknown }).type : undefined;
    if (!res.headersSent && (type === 'entity.parse.failed' || type === 'entity.too.large')) {
      res.status(400).json({ error: 'invalid_input' });
      return;
    }
    const method = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(req.method) ? req.method : 'OTHER';
    console.error(JSON.stringify({
      level: 'error', event: 'request_failed', area: requestArea(req), method,
      status: res.headersSent ? res.statusCode : status, ...errorDetails(error),
    }));
    // Express's default handler must never receive the original sensitive error.
    if (res.headersSent) { next(new Error('STARK response failed')); return; }
    res.set('Cache-Control', 'no-store').status(status).json({
      error: status === 503 ? 'authentication_unavailable' : 'internal_error',
    });
  };
}
