// ============================================================
// HTTP — Serves any Vict app over HTTP
// ============================================================
//
// Absorbed from @vict/gateway. All endpoints in one file.
// ~100 lines of routing. Takes a Servable.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Servable, HttpOptions, HttpInstance } from './types.js';
import { loadPlaybooks } from './playbook-loader.js';

// ── Global safety net ──────────────────────────────────────
// Prevent unhandled rejections from async processing inside the
// delivery loop (resume, processNode, handleError) from crashing
// the HTTP server process. Errors inside the engine are already
// emitted as node-error events; this catches anything that slips
// through due to future bugs or edge cases.

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection in Vict server:', reason);
});

// ── serve() ─────────────────────────────────────────────────

export async function serve(app: Servable, options?: HttpOptions): Promise<HttpInstance> {
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    // CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url ?? '/', `http://${req.headers.host}`);

    try {
      const result = await route(req, url, app);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const status = (err as any)?.status ?? 500;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: message }));
    }
  });

  const port = options?.port ?? 0;
  const host = options?.host ?? 'localhost';

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve({
        server,
        url: `http://${host}:${actualPort}`,
        close: () => server.close(),
      });
    });
  });
}

// ── Routing ─────────────────────────────────────────────────

async function route(req: IncomingMessage, url: URL, app: Servable): Promise<any> {
  const method = req.method ?? 'GET';
  const path = url.pathname;

  // ── Agent endpoints ───────────────────────────────────────

  // GET /grammar — merged grammar schema (same as /describe, kept for compat)
  if ((path === '/grammar' || path === '/describe') && method === 'GET') {
    return app.engine.describe();
  }

  // GET /state — full runtime state
  if (path === '/state' && method === 'GET') {
    return app.inspect();
  }

  // GET /inspect — same as /state (backward compat)
  if (path === '/inspect' && method === 'GET') {
    return app.inspect();
  }

  // ── Execution endpoints ───────────────────────────────────

  // POST /execute
  if (path === '/execute' && method === 'POST') {
    const body = await readBody(req);
    const { nodeId, payload } = JSON.parse(body);
    if (!nodeId) throw new Error('Missing required field: nodeId');
    return app.execute(nodeId, payload);
  }

  // POST /test/:id
  if (path.startsWith('/test/') && method === 'POST') {
    if (!app.test) throw new Error('test not supported by this app');
    const pieceId = decodeURIComponent(path.slice(6)); // "/test/" = 6 chars
    const body = await readBody(req);
    const { payload } = JSON.parse(body);
    return app.test(pieceId, payload);
  }

  // POST /check
  if (path === '/check' && method === 'POST') {
    if (!app.check) throw new Error('check not supported by this app');
    const body = await readBody(req);
    const { yaml } = JSON.parse(body);
    if (!yaml) throw new Error('Missing required field: yaml');
    return app.check(yaml);
  }

  // ── Live editing endpoints ────────────────────────────────

  // GET /graph
  if (path === '/graph' && method === 'GET') {
    if (!app.getGraph) throw new Error('getGraph not supported by this app');
    return { yaml: app.getGraph() };
  }

  // POST /edit
  if (path === '/edit' && method === 'POST') {
    if (!app.edit) throw new Error('edit not supported by this app');
    const body = await readBody(req);
    const batch = JSON.parse(body);
    return app.edit(batch);
  }

  // POST /resume/:gateId
  if (path.startsWith('/resume/') && method === 'POST') {
    if (!app.resumeGate) throw new Error('resumeGate not supported by this app');
    const gateId = decodeURIComponent(path.slice(8)); // "/resume/" = 8 chars
    const body = await readBody(req);
    const { payload, condition } = JSON.parse(body);
    return app.resumeGate(gateId, payload ?? {}, condition);
  }

  // ── Trace endpoint ────────────────────────────────────────

  // GET /trace/:id
  if (path.startsWith('/trace/') && method === 'GET') {
    if (!app.trace) throw new Error('trace not supported by this app');
    const pieceId = decodeURIComponent(path.slice(7)); // "/trace/" = 7 chars
    return app.trace(pieceId);
  }

  // GET /layout — parsed layout screens (for client-side rendering)
  if (path === '/layout' && method === 'GET') {
    const screens = app.getLayout?.();
    return { screens: screens ?? [] };
  }

  // ── Language endpoints ────────────────────────────────────

  // GET /language — list all loaded languages
  if (path === '/language' && method === 'GET') {
    if (!app.languages) throw new Error('languages not supported by this app');
    return { languages: app.languages() };
  }

  // POST /language/validate — validate proposed grammar.yaml
  if (path === '/language/validate' && method === 'POST') {
    if (!app.languageValidate) throw new Error('languageValidate not supported by this app');
    const body = await readBody(req);
    const { yaml } = JSON.parse(body);
    if (yaml === undefined || yaml === null) throw new Error('Missing required field: yaml');
    return app.languageValidate(yaml);
  }

  // GET /language/:id — full detail of one language
  if (path.startsWith('/language/') && method === 'GET') {
    if (!app.language) throw new Error('language not supported by this app');
    const id = decodeURIComponent(path.slice(10)); // "/language/" = 10 chars
    const detail = app.language(id);
    if (!detail) {
      const err = new Error(`Language not found: ${id}`);
      (err as any).status = 404;
      throw err;
    }
    return detail;
  }

  // ── Playbook endpoints ──────────────────────────────────────

  // GET /playbooks — catalog (lightweight)
  if (path === '/playbooks' && method === 'GET') {
    if (!app.playbooks) throw new Error('playbooks not supported by this app');
    const patterns = app.playbooks();
    return { patterns };
  }

  // GET /playbooks/:name — full entry
  if (path.startsWith('/playbooks/') && method === 'GET') {
    if (!app.playbook) throw new Error('playbook not supported by this app');
    const name = decodeURIComponent(path.slice(11)); // "/playbooks/" = 11 chars
    const entry = app.playbook(name);
    if (!entry) {
      throw new Error(`Playbook not found: ${name}`);
    }
    return entry;
  }

  // ── Event endpoints ───────────────────────────────────────

  // POST /reset — clear the graph
  if (path === '/reset' && method === 'POST') {
    if (!app.resetGraph) throw new Error('resetGraph not supported by this app');
    return app.resetGraph();
  }

  // GET /event-log
  if (path === '/event-log' && method === 'GET') {
    return app.engine.getEventLog();
  }

  // DELETE /event-log
  if (path === '/event-log' && method === 'DELETE') {
    app.engine.clearEventLog();
    return { ok: true };
  }

  throw new Error(`Unknown route: ${method} ${path}`);
}

// ── Helpers ─────────────────────────────────────────────────

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => data += chunk);
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}
