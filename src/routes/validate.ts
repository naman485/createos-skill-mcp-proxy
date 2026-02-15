import { Router, Request, Response } from 'express';
import { validateSpec } from '../lib/parser.js';
import { success, error } from '../utils/response.js';

const router = Router();

router.post('/', async (req: Request, res: Response) => {
  const startTime = Date.now();

  try {
    const { spec } = req.body;

    if (!spec) {
      return error(res, 'INVALID_INPUT', 'spec is required');
    }

    const result = await validateSpec(spec);

    success(res, result, startTime, 0);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    error(res, 'VALIDATION_ERROR', message);
  }
});

export default router;
