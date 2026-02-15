import { Router, Request, Response } from 'express';
import { snakeCase } from 'change-case';
import { parseSpec } from '../lib/parser.js';
import { success, error } from '../utils/response.js';

const router = Router();

router.post('/', async (req: Request, res: Response) => {
  const startTime = Date.now();

  try {
    const { spec } = req.body;

    if (!spec) {
      return error(res, 'INVALID_INPUT', 'spec is required');
    }

    const parsed = await parseSpec(spec);

    const proposedTools = parsed.endpoints.map(endpoint => {
      const name = endpoint.operationId
        ? snakeCase(endpoint.operationId)
        : snakeCase(`${endpoint.method.toLowerCase()}_${endpoint.path.replace(/[{}\/]/g, '_')}`);

      const paramCount = endpoint.parameters.length + (endpoint.requestBody ? 1 : 0);
      const complexity = paramCount <= 2 ? 'simple' : paramCount <= 5 ? 'moderate' : 'complex';

      return {
        name,
        method: endpoint.method,
        path: endpoint.path,
        description: endpoint.summary || endpoint.description || `${endpoint.method} ${endpoint.path}`,
        parameters: paramCount,
        complexity
      };
    });

    const suggestedSubset = proposedTools
      .filter(t => t.complexity !== 'complex')
      .slice(0, 5)
      .map(t => `${t.method} ${t.path}`);

    success(res, {
      api: {
        title: parsed.title,
        version: parsed.version,
        baseUrl: parsed.baseUrl,
        authSchemes: parsed.authSchemes,
        totalEndpoints: parsed.endpoints.length
      },
      proposedTools,
      recommendations: {
        suggestedName: snakeCase(parsed.title) + '-mcp',
        estimatedTools: parsed.endpoints.length,
        estimatedLines: parsed.endpoints.length * 60 + 200,
        suggestedSubset,
        reason: 'These endpoints cover the core operations with manageable complexity'
      }
    }, startTime, 0);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    error(res, 'PARSE_ERROR', message);
  }
});

export default router;
