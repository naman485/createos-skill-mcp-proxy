import express from 'express';
import cors from 'cors';
import generateRoute from './routes/generate.js';
import analyzeRoute from './routes/analyze.js';
import validateRoute from './routes/validate.js';

const app = express();
const PORT = parseInt(process.env.PORT || '3000', 10);
const VERSION = '1.0.0';
const startTime = Date.now();

app.use(cors());
app.use(express.json({ limit: '5mb' }));

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: Math.floor((Date.now() - startTime) / 1000),
    version: VERSION
  });
});

app.get('/', (req, res) => {
  res.json({
    name: 'mcp-proxy',
    version: VERSION,
    description: 'Turn any REST API into an MCP server in 30 seconds',
    endpoints: [
      { method: 'POST', path: '/api/generate', description: 'Generate MCP server from OpenAPI spec' },
      { method: 'POST', path: '/api/analyze', description: 'Analyze spec and preview tools (free)' },
      { method: 'POST', path: '/api/validate', description: 'Validate OpenAPI spec (free)' }
    ],
    docs: '/docs',
    health: '/health'
  });
});

app.get('/docs', (req, res) => {
  res.send(`<!DOCTYPE html>
<html>
<head>
  <title>MCP Proxy - API Documentation</title>
  <style>
    body { font-family: system-ui; background: #0d1117; color: #c9d1d9; padding: 2rem; max-width: 900px; margin: 0 auto; }
    h1 { color: #58a6ff; }
    h2 { color: #58a6ff; border-bottom: 1px solid #30363d; padding-bottom: 0.5rem; margin-top: 2rem; }
    pre { background: #161b22; padding: 1rem; border-radius: 8px; overflow-x: auto; }
    code { color: #79c0ff; }
    .endpoint { background: #161b22; padding: 1rem; border-radius: 8px; margin: 1rem 0; border-left: 3px solid #58a6ff; }
    .method { background: #238636; color: white; padding: 0.2rem 0.5rem; border-radius: 4px; font-weight: bold; }
    .free { background: #1f6feb; color: white; padding: 0.2rem 0.5rem; border-radius: 4px; font-size: 0.8rem; margin-left: 0.5rem; }
  </style>
</head>
<body>
  <h1>MCP Proxy</h1>
  <p>Turn any REST API into an MCP server in 30 seconds.</p>

  <h2>Endpoints</h2>

  <div class="endpoint">
    <h3><span class="method">POST</span> /api/analyze <span class="free">FREE</span></h3>
    <p>Preview what tools would be generated from an OpenAPI spec.</p>
    <pre><code>curl -X POST ${req.protocol}://${req.get('host')}/api/analyze \\
  -H "Content-Type: application/json" \\
  -d '{"spec": "https://petstore3.swagger.io/api/v3/openapi.json"}'</code></pre>
  </div>

  <div class="endpoint">
    <h3><span class="method">POST</span> /api/validate <span class="free">FREE</span></h3>
    <p>Validate an OpenAPI spec.</p>
    <pre><code>curl -X POST ${req.protocol}://${req.get('host')}/api/validate \\
  -H "Content-Type: application/json" \\
  -d '{"spec": "https://petstore3.swagger.io/api/v3/openapi.json"}'</code></pre>
  </div>

  <div class="endpoint">
    <h3><span class="method">POST</span> /api/generate</h3>
    <p>Generate a complete MCP server project.</p>
    <pre><code>curl -X POST ${req.protocol}://${req.get('host')}/api/generate \\
  -H "Content-Type: application/json" \\
  -d '{
    "spec": "https://petstore3.swagger.io/api/v3/openapi.json",
    "options": {
      "name": "petstore-mcp",
      "outputFormat": "json"
    }
  }'</code></pre>
  </div>
</body>
</html>`);
});

app.use('/api/generate', generateRoute);
app.use('/api/analyze', analyzeRoute);
app.use('/api/validate', validateRoute);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: { code: 'NOT_FOUND', message: 'Endpoint not found' }
  });
});

app.listen(PORT, () => {
  console.log(`MCP Proxy v${VERSION} running on port ${PORT}`);
});
