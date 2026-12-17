import { NextFunction, Request, Response } from 'express';

export function notFound(_req: Request, res: Response) {
  res.status(404).json({ message: 'Not found' });
}

function sanitizeError(err: unknown) {
  const anyErr = err as any;
  const code = typeof anyErr?.code === 'string' ? anyErr.code : undefined;
  const status = typeof anyErr?.status === 'number' ? anyErr.status : undefined;
  const message = err instanceof Error ? err.message : String(err);
  const stack = err instanceof Error ? err.stack : undefined;
  // Avoid leaking secrets that might appear in SQL or messages.
  const safeMessage = message
    .replace(/password\s*=\s*'[^']*'/gi, "password='[REDACTED]'")
    .replace(/password\s*=\s*"[^"]*"/gi, 'password="[REDACTED]"')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/g, 'Bearer [REDACTED]');
  const safeStack = stack
    ? stack
        .replace(/password\s*=\s*'[^']*'/gi, "password='[REDACTED]'")
        .replace(/password\s*=\s*"[^"]*"/gi, 'password="[REDACTED]"')
        .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/g, 'Bearer [REDACTED]')
    : undefined;
  return { code, status, message: safeMessage, stack: safeStack };
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const info = sanitizeError(err);
  const status = info.status ?? 500;
  // Structured server-side log (no request body/headers/tokens).
  console.error('[api:error]', {
    method: req.method,
    path: req.originalUrl || req.url,
    status,
    code: info.code,
    message: info.message,
  });
  if (info.stack) console.error(info.stack);

  if (err instanceof Error && err.message.includes('Duplicate entry')) {
    return res.status(409).json({ message: 'A record with that value already exists.' });
  }

  const message = status === 500 ? 'Internal server error' : info.message;
  res.status(status).json({ message });
}
