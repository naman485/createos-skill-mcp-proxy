import SwaggerParser from '@apidevtools/swagger-parser';
import yaml from 'js-yaml';
import { OpenAPI, OpenAPIV3 } from 'openapi-types';

export interface ParsedEndpoint {
  method: string;
  path: string;
  operationId?: string;
  summary?: string;
  description?: string;
  parameters: ParameterInfo[];
  requestBody?: RequestBodyInfo;
  responses: Record<string, ResponseInfo>;
}

export interface ParameterInfo {
  name: string;
  in: string;
  required: boolean;
  type: string;
  description?: string;
}

export interface RequestBodyInfo {
  required: boolean;
  contentType: string;
  schema: object;
}

export interface ResponseInfo {
  description: string;
  schema?: object;
}

export interface ParsedSpec {
  title: string;
  version: string;
  baseUrl: string;
  authSchemes: string[];
  endpoints: ParsedEndpoint[];
}

export async function parseSpec(spec: string | object): Promise<ParsedSpec> {
  let specObj: object;

  if (typeof spec === 'string') {
    if (spec.startsWith('http://') || spec.startsWith('https://')) {
      const response = await fetch(spec);
      if (!response.ok) {
        throw new Error(`Could not fetch spec from URL: ${response.statusText}`);
      }
      const text = await response.text();
      try {
        specObj = JSON.parse(text);
      } catch {
        specObj = yaml.load(text) as object;
      }
    } else {
      try {
        specObj = JSON.parse(spec);
      } catch {
        specObj = yaml.load(spec) as object;
      }
    }
  } else {
    specObj = spec;
  }

  const api = await SwaggerParser.dereference(specObj as OpenAPI.Document) as OpenAPIV3.Document;

  const title = api.info?.title || 'API';
  const version = api.info?.version || '1.0.0';

  let baseUrl = '';
  if (api.servers && api.servers.length > 0) {
    baseUrl = api.servers[0].url;
  }

  const authSchemes: string[] = [];
  if (api.components?.securitySchemes) {
    for (const [, scheme] of Object.entries(api.components.securitySchemes)) {
      const s = scheme as OpenAPIV3.SecuritySchemeObject;
      if (s.type === 'http' && s.scheme === 'bearer') authSchemes.push('bearer');
      else if (s.type === 'apiKey') authSchemes.push('apiKey');
      else if (s.type === 'http' && s.scheme === 'basic') authSchemes.push('basic');
      else if (s.type === 'oauth2') authSchemes.push('oauth2');
    }
  }

  const endpoints: ParsedEndpoint[] = [];

  if (api.paths) {
    for (const [path, pathItem] of Object.entries(api.paths)) {
      if (!pathItem) continue;

      const methods = ['get', 'post', 'put', 'delete', 'patch'] as const;

      for (const method of methods) {
        const operation = (pathItem as Record<string, OpenAPIV3.OperationObject>)[method];
        if (!operation) continue;

        const parameters: ParameterInfo[] = [];

        if (operation.parameters) {
          for (const param of operation.parameters) {
            const p = param as OpenAPIV3.ParameterObject;
            parameters.push({
              name: p.name,
              in: p.in,
              required: p.required || false,
              type: (p.schema as OpenAPIV3.SchemaObject)?.type || 'string',
              description: p.description
            });
          }
        }

        let requestBody: RequestBodyInfo | undefined;
        if (operation.requestBody) {
          const rb = operation.requestBody as OpenAPIV3.RequestBodyObject;
          const content = rb.content;
          const contentType = Object.keys(content)[0] || 'application/json';
          requestBody = {
            required: rb.required || false,
            contentType,
            schema: content[contentType]?.schema || {}
          };
        }

        const responses: Record<string, ResponseInfo> = {};
        if (operation.responses) {
          for (const [code, resp] of Object.entries(operation.responses)) {
            const r = resp as OpenAPIV3.ResponseObject;
            responses[code] = {
              description: r.description || '',
              schema: r.content?.['application/json']?.schema
            };
          }
        }

        endpoints.push({
          method: method.toUpperCase(),
          path,
          operationId: operation.operationId,
          summary: operation.summary,
          description: operation.description,
          parameters,
          requestBody,
          responses
        });
      }
    }
  }

  return { title, version, baseUrl, authSchemes, endpoints };
}

export async function validateSpec(spec: string | object): Promise<{
  valid: boolean;
  version: string;
  errors: Array<{ path: string; message: string }>;
  warnings: Array<{ path: string; message: string }>;
  stats: { paths: number; schemas: number; parameters: number };
}> {
  try {
    const parsed = await parseSpec(spec);

    const warnings: Array<{ path: string; message: string }> = [];

    for (const endpoint of parsed.endpoints) {
      if (!endpoint.description && !endpoint.summary) {
        warnings.push({
          path: `/paths${endpoint.path}/${endpoint.method.toLowerCase()}`,
          message: 'Missing operation description'
        });
      }
    }

    return {
      valid: true,
      version: '3.0.x',
      errors: [],
      warnings,
      stats: {
        paths: parsed.endpoints.length,
        schemas: 0,
        parameters: parsed.endpoints.reduce((acc, e) => acc + e.parameters.length, 0)
      }
    };
  } catch (err) {
    return {
      valid: false,
      version: 'unknown',
      errors: [{ path: '/', message: (err as Error).message }],
      warnings: [],
      stats: { paths: 0, schemas: 0, parameters: 0 }
    };
  }
}
