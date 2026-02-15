import { Router, Request, Response } from 'express';
import archiver from 'archiver';
import { parseSpec } from '../lib/parser.js';
import { generateProject, GenerateOptions } from '../lib/generator.js';
import { success, error } from '../utils/response.js';

const router = Router();

interface GenerateRequest {
  spec: string | object;
  options?: GenerateOptions & { outputFormat?: 'json' | 'zip' | 'tar' };
}

router.post('/', async (req: Request, res: Response) => {
  const startTime = Date.now();

  try {
    const { spec, options = {} } = req.body as GenerateRequest;

    if (!spec) {
      return error(res, 'INVALID_INPUT', 'spec is required');
    }

    const parsedSpec = await parseSpec(spec);

    if (parsedSpec.endpoints.length === 0) {
      return error(res, 'INVALID_SPEC', 'Spec has no endpoints');
    }

    const project = generateProject(parsedSpec, options);

    if (options.outputFormat === 'zip') {
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${project.name}.zip"`);

      const archive = archiver('zip', { zlib: { level: 9 } });
      archive.pipe(res);

      for (const [path, content] of Object.entries(project.files)) {
        archive.append(content, { name: `${project.name}/${path}` });
      }

      await archive.finalize();
      return;
    }

    success(res, { project }, startTime, 100);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';

    if (message.includes('Could not fetch')) {
      return error(res, 'FETCH_ERROR', message);
    }

    error(res, 'PARSE_ERROR', message);
  }
});

export default router;
