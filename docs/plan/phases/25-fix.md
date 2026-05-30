# Phase 25 Fix — Kit-Svelte Boot Architecture + Config Resolution

## Context

Phase 25 was completed. Kit-svelte was built with adapter, panels, boot helper, item renderer, adapter.yaml, templates, and scaffold `--adapter` flag. But three gaps were discovered during initial testing:

1. **Runtime CLI doesn't resolve `${ENV_VAR}` in config** — `runtime/src/cli.ts` passes literal `"${SUPABASE_URL}"` to language factories. The SupabaseGrammar tries to use it as a URL and fails silently.

2. **Supabase client doesn't detect unresolved templates** — `lang-supabase/src/client.ts` treats `"${SUPABASE_URL}"` as a truthy string, skips the `process.env` fallback, and creates a broken client that returns empty data.

3. **kit-svelte's bootVict() can't run in the browser** — The template has `bootVict()` running in `+page.svelte` (client-side), but Vict boot creates grammar instances, engine instances, and closures that don't survive SvelteKit's JSON serialization. Also, `process.env` doesn't exist in the browser, so config resolution fails.

## What to fix

### Fix 1: Config env var resolution in runtime CLI

**File:** `runtime/src/cli.ts`

Read the file. Find where `langConfig` is extracted from the grammar declaration (search for `grammarDecl.config`). Before passing it to the language factory, resolve `${...}` patterns:

```typescript
function resolveConfigEnvVars(config: Record<string, any> | undefined): Record<string, any> | undefined {
  if (!config) return config;
  const resolved: Record<string, any> = {};
  for (const [key, value] of Object.entries(config)) {
    if (typeof value === 'string') {
      resolved[key] = value.replace(/\$\{(\w+)\}/g, (_, varName) => {
        const envVal = process.env[varName];
        if (envVal === undefined) {
          console.warn(`  Warning: Config ${key} references \${${varName}} but env var is not set`);
          return value; // keep original if not found
        }
        return envVal;
      });
    } else {
      resolved[key] = value;
    }
  }
  return resolved;
}
```

Apply `resolveConfigEnvVars()` wherever `langConfig` is passed to a language factory or boot function. Search for all occurrences.

### Fix 2: Template detection in Supabase client

**File:** `lang-supabase/src/client.ts`

Read the file. Find where `config.url` and `config.key` are read. Add detection for unresolved `${...}` patterns:

```typescript
// If config contains unresolved template, treat as missing and fall back to env
let url = config?.url;
if (url && /^\$\{.*\}$/.test(url)) {
  url = undefined;
}
if (!url) url = process.env.SUPABASE_URL;

let key = config?.key;
if (key && /^\$\{.*\}$/.test(key)) {
  key = undefined;
}
if (!key) key = process.env.SUPABASE_ANON_KEY;
```

This is defense-in-depth — even if the CLI fix misses something, the client falls back gracefully instead of silently failing.

### Fix 3: Restructure kit-svelte boot architecture

This is the big one. The current `bootVict()` tries to do everything: parse YAML, create grammars, boot engine. This can't work in a browser because:
- Grammar instances (functions, closures) don't serialize
- `process.env` doesn't exist
- File system doesn't exist

**The fix:** Split kit-svelte into two roles:

1. **Server-side:** The Vict engine runs via the runtime CLI (`npx tsx runtime/src/cli.ts ./task-manager --port=4321`). This already works — it boots grammars, serves HTTP, resolves config.

2. **Client-side (kit-svelte):** Creates Renderer, LayoutEngine, and a thin HTTP connector to the running Vict server. Does NOT boot the engine. Does NOT parse YAML. Does NOT create grammar instances.

**Files to change in `kit-svelte/`:**

#### `src/boot.ts` — Replace bootVict with connectVict

```typescript
interface ConnectConfig {
  /** URL of the running Vict HTTP server */
  serverUrl: string;
  /** Pre-parsed screens (from layout YAML, resolved server-side) */
  screens: Screen[];
}

interface ConnectedApp {
  /** Renderer for resolving screens */
  renderer: Renderer;
  /** LayoutEngine for interactive state */
  engine: LayoutEngine;
  /** Execute a flow at a source node */
  execute: (nodeId: string, payload: any) => Promise<any>;
  /** Read store data */
  read: (grammarId: string, storeId: string) => Promise<any[]>;
  /** Subscribe to store changes */
  subscribe: (onUpdate: (stores: Record<string, any[]>) => void) => void;
  /** Get the current graph state */
  state: () => Promise<any>;
}

function connectVict(config: ConnectConfig): ConnectedApp;
```

`connectVict()`:
1. Creates a Renderer and LayoutEngine (pure computation, runs in browser fine)
2. Creates an HTTP client that calls the Vict server's `/execute`, `/state` endpoints
3. Polls or subscribes to `/state` for store changes (or uses SSE if available)
4. Returns the ConnectedApp with renderer, engine, execute, read, subscribe

#### `templates/+page.server.ts` — Server-side data loading

```typescript
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLayoutBlueprint } from '@vict/lang-space';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = resolve(__dirname, '../..');

export async function load() {
  // Read layout YAML and parse screens server-side
  const layoutYaml = readFileSync(resolve(APP_ROOT, 'layout.yaml'), 'utf-8');
  const parsedLayout = parseLayoutBlueprint(layoutYaml);

  // Read app.yaml for any other server-side data
  const appYaml = readFileSync(resolve(APP_ROOT, 'app.yaml'), 'utf-8');

  return {
    screens: parsedLayout.screens,
    appYaml,
  };
}
```

No grammar construction. No engine boot. Just reads files and parses layout.

#### `templates/+page.svelte` — Client-side connection

```svelte
<script>
  import { connectVict, createAdapter, registerPanels } from '@vict/kit-svelte';
  import { createGridview } from 'dockview-core';

  let { data } = $props();
  let stores = $state({});
  let container;

  const VICT_SERVER = 'http://localhost:4321';

  const { renderer, engine, execute, read, subscribe } = connectVict({
    serverUrl: VICT_SERVER,
    screens: data.screens,
  });

  subscribe((updated) => { stores = updated; });

  $effect(() => {
    if (!container) return;

    const gridApi = createGridview(container, {
      components: registerPanels(),
    });

    const adapter = createAdapter({
      gridApi, engine, renderer, screens: data.screens,
      initialScreen: data.screens[0].id,
      getStoreData: () => stores,
      inject: (id, payload) => execute(id, payload),
    });
    adapter.start();
  });
</script>

<div bind:this={container} class="h-screen w-screen"></div>
```

#### `src/connector.ts` — New file: HTTP client for Vict server

```typescript
/**
 * HTTP connector — thin client that talks to a running Vict server.
 * Replaces bootVict's in-process boot with remote calls.
 */
export class VictConnector {
  private baseUrl: string;

  constructor(serverUrl: string) {
    this.baseUrl = serverUrl.replace(/\/$/, '');
  }

  async execute(nodeId: string, payload: any): Promise<any> {
    const res = await fetch(`${this.baseUrl}/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nodeId, payload }),
    });
    return res.json();
  }

  async state(): Promise<any> {
    const res = await fetch(`${this.baseUrl}/state`);
    return res.json();
  }

  async read(grammarId: string, storeId: string): Promise<any[]> {
    const state = await this.state();
    return state.stores?.[storeId] ?? [];
  }

  /** Poll for store changes. Returns unsubscribe function. */
  subscribe(onUpdate: (stores: Record<string, any[]>) => void, intervalMs = 1000): () => void {
    let active = true;
    const poll = async () => {
      if (!active) return;
      try {
        const state = await this.state();
        onUpdate(state.stores ?? {});
      } catch {}
      if (active) setTimeout(poll, intervalMs);
    };
    poll();
    return () => { active = false; };
  }
}
```

Polling is the simplest approach. SSE or WebSocket can be added later as an optimization.

#### `src/index.ts` — Update exports

Remove `bootVict`. Add `connectVict`, `VictConnector`.

#### `src/boot.ts` — Delete or deprecate

The old `bootVict` approach doesn't work. Replace with `connectVict` from connector.ts.

#### `adapter.yaml` — Update guide section

The guide section should now describe:
1. Start the Vict server: `npx tsx runtime/src/cli.ts ./my-app --port=4321`
2. Start SvelteKit: `npm run dev`
3. The frontend connects to the Vict server via `connectVict()`

### Fix 4: Update Phase 26A prompt

The 26A prompt references `bootVict`. Update to use `connectVict` pattern. The app now runs two processes: Vict CLI server + SvelteKit dev server.

### Fix 5: Update consumption guide Section 8

Section 8 in `docs/spec/15-app-consumption.md` was added in the first Phase 25 run. Update it to reflect the connectVict pattern instead of bootVict.

## What NOT to change

- Do NOT modify engine, grammar, or core lang-* processor logic
- Do NOT change lang-space's Renderer, LayoutEngine, or types — they work fine in the browser
- Do NOT change the scaffold or CLI init logic — those work
- Do NOT change panel components — they're fine
- Do NOT change adapter.ts — it still takes the same config

## Tests

- `lang-supabase/tests/` — test that client detects `${...}` and falls back to env
- `runtime/tests/` — test that CLI resolves `${ENV_VAR}` in config
- `kit-svelte/tests/connector.test.ts` — test HTTP connector with mock server
- `kit-svelte/tests/boot.test.ts` — update or replace for connectVict
- All framework tests must still pass (1210+)

## This is done when

- `runtime/src/cli.ts` resolves `${...}` in config before passing to factories
- `lang-supabase/src/client.ts` detects unresolved templates and falls back to env
- kit-svelte uses `connectVict()` (HTTP connector) instead of `bootVict()` (in-process boot)
- Templates reflect the two-server architecture (Vict CLI + SvelteKit)
- All framework tests pass
- kit-svelte tests pass
- Phase 26A prompt updated
- Consumption guide Section 8 updated
