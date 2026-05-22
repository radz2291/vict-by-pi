# @vict/gateway — Discourse

## The Analogy

A running Vict app has two mouths:

```
Browser (human)   → the visual mouth. Components render data. User clicks inject data.
Gateway (machine) → the HTTP mouth. Agents query state. Tools execute flows.
```

Both talk to the same running app. Both see the same graph. Both can inject data and read state.

In linguistics, **Discourse** is the study of how language is used between participants — who speaks, who listens, how turns are taken. The gateway is Vict's discourse system — it opens a conversation channel between the app and anything that speaks HTTP.

---

## Where It Sits

```
                    ┌──────────────┐
                    │ @vict/runtime │  (boots the app)
                    └──────┬───────┘
                           │
                    ┌──────▼───────┐
                    │ Running App   │
                    │ (Servable)    │
                    └──┬────────┬──┘
                       │        │
              ┌────────▼──┐  ┌──▼────────┐
              │  Browser   │  │  Gateway   │
              │  (human)   │  │  (machine) │
              └───────────┘  └───────────┘
```

The gateway is NOT part of the linguistic stack. It sits **beside** the running app, opening a second channel. It's a consumer of the runtime's output, not a participant in the layer system.

---

## The Package

```
@vict/gateway/
  src/
    gateway.ts        ← serve() function, HTTP server, routing
    types.ts          ← Servable interface, GatewayOptions, GatewayInstance
    cli.ts            ← CLI: boots app from app.yaml, serves it
    meta.ts           ← raw self-facts (for @vict/agent to collect)
    index.ts          ← public API
```

### Dependencies

```json
{
  "dependencies": {
    "@vict/runtime": "file:../runtime",
    "@vict/agent": "file:../agent"
  }
}
```

Gateway depends on runtime (to boot) and agent (to build context). It does NOT depend on any language module.

---

## The Servable Contract

The gateway knows nothing about YAML, grammars, language modules, or boot sequences. It only knows about the `Servable` interface:

```ts
interface Servable {
  /** The running engine */
  engine: GraphEngine;

  /** Inject data and return structured execution result */
  execute(nodeId: string, payload: any): Promise<ExecutionResult>;

  /** Full runtime state in one call */
  inspect(): InspectionResult;

  /** Validate a proposed blueprint without loading (optional) */
  check?(blueprintYaml: string): LoadResult;
}
```

This is clean separation. The gateway is agnostic. Any running app that implements `Servable` can be served.

---

## The API Surface

### Current endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/context` | Agent context — full self-description from @vict/agent |
| `GET` | `/context/trace/:id` | Trace the live graph from a piece |
| `POST` | `/context/classify` | Classify a concern by linguistic layer |
| `GET` | `/inspect` | Full live state: pieces, stores, events |
| `POST` | `/execute` | Inject data at a piece, run the delivery loop |
| `POST` | `/check` | Validate a proposed blueprint (dry run) |
| `GET` | `/describe` | Grammar schema: types and connections |
| `GET` | `/event-log` | Recorded events with timestamps |
| `DELETE` | `/event-log` | Clear the event log |

### How context endpoints work

Gateway doesn't build context itself. It delegates to `@vict/agent`:

```ts
// gateway.ts

async function route(req, url, app, agent) {
  // Agent context
  if (path === '/context') {
    const register = url.searchParams.get('register') ?? 'full';
    return agent.buildContext(app, register);
  }

  if (path.startsWith('/context/trace/')) {
    const pieceId = path.split('/context/trace/')[1];
    return agent.trace(app, pieceId);
  }

  if (path === '/context/classify' && method === 'POST') {
    const { concern } = JSON.parse(await readBody(req));
    return agent.classify(concern);
  }

  // Direct app interaction
  if (path === '/inspect') return app.inspect();
  if (path === '/execute' && method === 'POST') {
    const { nodeId, payload } = JSON.parse(await readBody(req));
    return app.execute(nodeId, payload);
  }
  if (path === '/check' && method === 'POST') {
    const { yaml } = JSON.parse(await readBody(req));
    return app.check(yaml);
  }
  if (path === '/describe') return app.engine.describe();
  if (path === '/event-log' && method === 'GET') return app.engine.getEventLog();
  if (path === '/event-log' && method === 'DELETE') {
    app.engine.clearEventLog();
    return { ok: true };
  }

  throw new Error(`Unknown route: ${method} ${path}`);
}
```

Gateway is a **router**. It receives HTTP requests, calls the right function (on the app or on the agent), and returns the result as JSON.

---

## The CLI

The CLI boots a Vict app and serves it over HTTP. In v2, it's **language-agnostic**:

```bash
# Boot any Vict app from its app.yaml
npx vict-gateway ./my-app --port 4321
```

### How it works

```ts
// cli.ts — reads app.yaml, boots generically, serves

import { boot } from '@vict/runtime';
import { serve } from './gateway.js';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// Parse args
const appDir = resolve(args[0] ?? '.');
const port = parseInt(args['--port'] ?? '0');

// Read app.yaml — the single source of truth
const appYaml = readFileSync(resolve(appDir, 'app.yaml'), 'utf-8');

// Boot — runtime handles everything (languages, blueprints, boot lifecycle)
const app = await boot(appYaml);

// Serve
const gateway = await serve(app, { port });
console.log(`Vict gateway on ${gateway.url}`);
console.log(`Routes: GET /context | GET /inspect | POST /execute | POST /check | ...`);
```

No language-specific imports. No `createAppFlowEntry()`. No `createPiServiceEntry()`. The runtime reads `app.yaml` and boots whatever is declared.

### v1 vs v2 CLI

```
v1 (current):
  import { createAppFlowEntry } from '@vict/app-flow';  ← hardcoded to app-flow
  Reads blueprint.yaml + grammar.yaml separately
  Discovers handlers manually

v2:
  import { boot } from '@vict/runtime';                  ← generic
  Reads app.yaml                                          ← single source of truth
  Runtime handles all language discovery and boot
```

---

## The `serve()` Function

The core function. Takes a `Servable`, returns a running HTTP server.

```ts
export async function serve(
  app: Servable,
  agent: AgentBuilder,
  options?: GatewayOptions
): Promise<GatewayInstance>
```

Returns:

```ts
interface GatewayInstance {
  server: Server;       // the running HTTP server
  url: string;          // e.g. "http://localhost:4321"
  close(): void;        // shut down
}
```

---

## Discourse Concepts Mapped

| Discourse concept | Gateway equivalent |
|---|---|
| **Turn-taking** | Request → Response. Agent sends `POST /execute`, gets result back. One turn. |
| **Participant** | Anyone who can reach the HTTP endpoint. Browser. AI agent. CLI. Another Vict app. |
| **Common ground** | `GET /inspect` — both participants see the same graph state, same stores. |
| **Clarification** | `POST /check` — "would this blueprint be valid?" without changing anything. |
| **Grounding** | `GET /describe` — "what language are you speaking? what types do you know?" |
| **Context setting** | `GET /context` — full briefing so a newcomer can participate. |
| **Repair** | `GET /context/trace/:id` — "something went wrong here, trace the path." |

---

## Gateway vs Agent — Clear Boundaries

```
Gateway OWNS:
  HTTP server creation and lifecycle
  Request routing (URL → function)
  CORS headers
  JSON serialization
  Error handling (try/catch → 500)

Gateway DOES NOT own:
  Context assembly           → @vict/agent
  Knowledge derivation       → @vict/agent
  Graph tracing              → @vict/agent
  Principle enforcement      → @vict/agent
  Template collection        → @vict/agent
  App booting (in CLI)       → @vict/runtime
  Language-specific logic    → @vict/lang-*
```

Gateway is the **pipe**. Agent is the **brain**. Runtime is the **engine**.

---

## The meta.ts

```ts
// gateway/src/meta.ts
export const meta = {
  layer: 'Discourse',
  role: 'Exposes a running Vict app over HTTP so agents and tools can interact with it.',
  rules: [
    'Gateway has zero knowledge of languages, YAML, or boot sequences.',
    'Gateway only knows the Servable interface and @vict/agent.',
    'Gateway does not assemble context — it delegates to @vict/agent.',
    'All endpoints return JSON.',
    'POST bodies are JSON with Content-Type: application/json.',
  ],
};
```

Minimal. Gateway doesn't have types or procedures to describe — it's a thin transport layer. Its meta is mostly rules about what it does NOT do.

---

## Summary

```
Gateway is Discourse.

It opens a conversation channel between a running Vict app and the outside world.

It owns:
  - HTTP transport
  - Request routing
  - JSON serialization

It does NOT own:
  - Context content (that's @vict/agent)
  - App logic (that's @vict/lang-*)
  - Boot sequence (that's @vict/runtime)

It's a pipe. A mouth. A channel.

The cultural advisor (@vict/agent) prepares the message.
The gateway delivers it.
They are separate concerns. One thinks. One delivers.
```
