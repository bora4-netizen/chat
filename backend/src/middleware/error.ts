import { NextFunction, Request, Response } from 'express';

export function notFound(_req: Request, res: Response) {
  res.status(404).json({ message: 'Not found' });
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  console.error(err);
  if (err instanceof Error && err.message.includes('Duplicate entry')) {
    return res.status(409).json({ message: 'A record with that value already exists.' });
  }
  const status = typeof (err as any)?.status === 'number' ? (err as any).status : 500;
  const message = err instanceof Error ? err.message : 'Internal server error';
  res.status(status).json({ message: status === 500 ? 'Internal server error' : message });
}
