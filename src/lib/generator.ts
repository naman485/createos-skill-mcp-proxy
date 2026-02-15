import { snakeCase, pascalCase, camelCase } from 'change-case';
import { ParsedSpec, ParsedEndpoint } from './parser.js';

export interface GeneratedProject {
  name: string;
  files: Record<string, string>;
  tools: ToolDefinition[];
  stats: {
    totalEndpoints: number;
    totalTools: number;
    linesOfCode: number;
    filesGenerated: number;
  };
}

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: object;
  endpoint: string;
}

export interface GenerateOptions {
  name?: string;
  description?: string;
  runtime?: 'node' | 'python';
  includeAuth?: boolean;
  authType?: string;
  selectedEndpoints?: string[];
  deployReady?: boolean;
}

function endpointToToolName(endpoint: ParsedEndpoint): string {
  if (endpoint.operationId) {
    return snakeCase(endpoint.operationId);
  }

  const method = endpoint.method.toLowerCase();
  const pathParts = endpoint.path
    .split('/')
    .filter(p => p && !p.startsWith('{'))
    .map(p => p.replace(/[^a-zA-Z0-9]/g, ''));

  const paramParts = endpoint.path
    .split('/')
    .filter(p => p.startsWith('{'))
    .map(p => 'by_' + snakeCase(p.replace(/[{}]/g, '')));

  return snakeCase([method, ...pathParts, ...paramParts].join('_'));
}

function generateToolInputSchema(endpoint: ParsedEndpoint): object {
  const properties: Record<string, object> = {};
  const required: string[] = [];

  for (const param of endpoint.parameters) {
    properties[param.name] = {
      type: param.type,
      description: param.description || `${param.name} parameter`
    };
    if (param.required) {
      required.push(param.name);
    }
  }

  if (endpoint.requestBody) {
    properties['body'] = {
      type: 'object',
      description: 'Request body'
    };
    if (endpoint.requestBody.required) {
      required.push('body');
    }
  }

  return {
    type: 'object',
    properties,
    required: required.length > 0 ? required : undefined
  };
}

function generateToolHandler(endpoint: ParsedEndpoint, toolName: string, baseUrl: string): string {
  const funcName = camelCase('handle_' + toolName);
  const args = endpoint.parameters.map(p => `${p.name}: ${p.type === 'integer' ? 'number' : 'string'}`).join(', ');

  let pathTemplate = endpoint.path;
  for (const param of endpoint.parameters.filter(p => p.in === 'path')) {
    pathTemplate = pathTemplate.replace(`{${param.name}}`, `\${args.${param.name}}`);
  }

  const queryParams = endpoint.parameters.filter(p => p.in === 'query');
  let queryString = '';
  if (queryParams.length > 0) {
    queryString = `
  const params = new URLSearchParams();
  ${queryParams.map(p => `if (args.${p.name}) params.append('${p.name}', String(args.${p.name}));`).join('\n  ')}
  const queryString = params.toString() ? '?' + params.toString() : '';`;
  }

  const hasBody = endpoint.requestBody !== undefined;
  const fetchOptions = hasBody
    ? `{
    method: '${endpoint.method}',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders()
    },
    body: JSON.stringify(args.body)
  }`
    : `{
    method: '${endpoint.method}',
    headers: getAuthHeaders()
  }`;

  return `
async function ${funcName}(args: { ${args}${hasBody ? ', body?: object' : ''} }) {
  ${queryString}
  const url = \`\${BASE_URL}${pathTemplate}${queryParams.length > 0 ? '${queryString}' : ''}\`;
  const response = await fetch(url, ${fetchOptions});
  const data = await response.json();
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
}`;
}

export function generateProject(spec: ParsedSpec, options: GenerateOptions = {}): GeneratedProject {
  const name = options.name || snakeCase(spec.title) + '_mcp';
  const description = options.description || `MCP server for ${spec.title}`;
  const runtime = options.runtime || 'node';

  let endpoints = spec.endpoints;
  if (options.selectedEndpoints && options.selectedEndpoints.length > 0) {
    endpoints = endpoints.filter(e =>
      options.selectedEndpoints!.includes(`${e.method} ${e.path}`)
    );
  }

  const tools: ToolDefinition[] = endpoints.map(endpoint => ({
    name: endpointToToolName(endpoint),
    description: endpoint.summary || endpoint.description || `${endpoint.method} ${endpoint.path}`,
    inputSchema: generateToolInputSchema(endpoint),
    endpoint: `${endpoint.method} ${endpoint.path}`
  }));

  const toolHandlers = endpoints.map(e =>
    generateToolHandler(e, endpointToToolName(e), spec.baseUrl)
  ).join('\n');

  const toolCases = tools.map(t =>
    `      case '${t.name}': return ${camelCase('handle_' + t.name)}(request.params.arguments as any);`
  ).join('\n');

  const toolDefinitions = tools.map(t => `    {
      name: '${t.name}',
      description: '${t.description.replace(/'/g, "\\'")}',
      inputSchema: ${JSON.stringify(t.inputSchema, null, 6).split('\n').join('\n      ')}
    }`).join(',\n');

  const indexTs = `import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  ListToolsRequestSchema,
  CallToolRequestSchema
} from '@modelcontextprotocol/sdk/types.js';

const BASE_URL = process.env.API_BASE_URL || '${spec.baseUrl}';
const API_KEY = process.env.API_KEY || '';

function getAuthHeaders(): Record<string, string> {
  if (!API_KEY) return {};
  return { 'Authorization': \`Bearer \${API_KEY}\` };
}
${toolHandlers}

const server = new Server({
  name: '${name}',
  version: '1.0.0'
}, {
  capabilities: { tools: {} }
});

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
${toolDefinitions}
  ]
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  switch (request.params.name) {
${toolCases}
    default:
      throw new Error(\`Unknown tool: \${request.params.name}\`);
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('${name} MCP server running');
}

main().catch(console.error);
`;

  const packageJson = {
    name,
    version: '1.0.0',
    description,
    type: 'module',
    scripts: {
      build: 'tsc',
      start: 'node dist/index.js'
    },
    dependencies: {
      '@modelcontextprotocol/sdk': '^1.0.0'
    },
    devDependencies: {
      '@types/node': '^20.11.0',
      typescript: '^5.3.3'
    }
  };

  const tsconfig = {
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      esModuleInterop: true,
      strict: true,
      skipLibCheck: true,
      outDir: 'dist',
      rootDir: 'src'
    },
    include: ['src/**/*']
  };

  const envExample = `API_BASE_URL=${spec.baseUrl}
API_KEY=your-api-key-here
`;

  const readme = `# ${name}

> ${description}

## Setup

\`\`\`bash
npm install
npm run build
\`\`\`

## Environment Variables

- \`API_BASE_URL\` - Base URL for the API (default: ${spec.baseUrl})
- \`API_KEY\` - API key for authentication

## Available Tools

${tools.map(t => `- **${t.name}**: ${t.description}`).join('\n')}

## Deploy to CreateOS

\`\`\`bash
npx createos deploy
\`\`\`

Runtime: node:20
`;

  const mcpToolJson = {
    name: name.replace(/-/g, '_'),
    description,
    tools: tools.map(t => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema
    }))
  };

  const files: Record<string, string> = {
    'package.json': JSON.stringify(packageJson, null, 2),
    'tsconfig.json': JSON.stringify(tsconfig, null, 2),
    'src/index.ts': indexTs,
    '.env.example': envExample,
    'README.md': readme,
    'mcp-tool.json': JSON.stringify(mcpToolJson, null, 2)
  };

  const linesOfCode = Object.values(files).reduce((acc, content) =>
    acc + content.split('\n').length, 0
  );

  return {
    name,
    files,
    tools,
    stats: {
      totalEndpoints: endpoints.length,
      totalTools: tools.length,
      linesOfCode,
      filesGenerated: Object.keys(files).length
    }
  };
}
