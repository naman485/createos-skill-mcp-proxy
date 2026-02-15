import { Response } from 'express';

interface SuccessMeta {
  credits: number;
  processingMs: number;
}

export function success<T>(res: Response, data: T, startTime: number, credits = 0): void {
  res.json({
    success: true,
    data,
    meta: {
      credits,
      processingMs: Date.now() - startTime
    }
  });
}

export function error(res: Response, code: string, message: string, status = 400): void {
  res.status(status).json({
    success: false,
    error: { code, message }
  });
}
