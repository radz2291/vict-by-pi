# Phase 12.5 Fix 3 — `POST /restart` with Store Preservation

## The problem

Every eval agent reports the same friction: adding a handler requires killing and restarting the server, which loses all in-memory store data. The agent's workflow is:

```
build graph → execute → stores have data → add handler → restart → stores empty → re-execute
```

This has been reported in every Phase 12 run (5 runs) and both Phase 12.5 runs. It's the #1 recurring friction point.

## The fix

Add a `POST /restart` endpoint that reloads handlers without killing the server process, and preserves store data across the reload.

Agent workflow becomes:
```bash
vict restart  # one command, stores preserved, handlers reloaded
```

## Architecture

The restart does NOT re-boot the entire engine. The graph, grammar, and engine stay loaded. Only the handlers are refreshed:

```
POST /restart
  1. Snapshot stores from stateManager
  2. Re-discover handler files in <app-dir>/handlers/
  3. Re-register handlers on grammar.handlerRegistry (overwrites existing)
  4. Restore stores from snapshot
  5. Return { restarted: true, handlers: [...], storesPreserved: true }
```

### What needs to change

**1. `runtime/src/cli.ts` — store handler discovery config for later reuse**

The CLI currently discovers handlers once at boot and passes them to the grammar. For restart, it needs to rediscover handlers and re-register them.

The challenge: `cli.ts` is a script that runs once, creates the grammar, boots, and serves. The server runs forever after that. The restart needs to happen inside the running server.

Solution: pass the handler discovery function and handler directory path to the app instance so it can call it again later.

In `cli.ts`, extract handler discovery into a reusable function and pass it to the boot config:

```ts
// Already exists: discoverHandlers(dir) function
// Add: pass the handler discovery context to boot

const app = await boot({
  grammar,
  parsedBlueprint,
  checkParser,
  blueprintPath,
  // NEW: restart context
  restartContext: {
    handlerDir: resolve(appDir, handlerDir),
    effectDir: resolve(appDir, effectDir),
    discoverHandlers,
  },
});
```

**2. `runtime/src/types.ts` — add restart context to BootConfig**

```ts
export interface RestartContext {
  handlerDir: string;
  effectDir: string;
  discoverHandlers: (dir: string) => Promise<Record<string, any>>;
}

export interface BootConfig {
  grammar: any;
  parsedBlueprint: any;
  checkParser?: any;
  blueprintPath?: string;
  restartContext?: RestartContext;  // NEW
}
```

**3. `runtime/src/boot.ts` — add restart method to AppInstance**

Add a `restart()` method to the returned AppInstance object:

```ts
// Inside boot(), add to the returned object:

async restart(): Promise<{ restarted: boolean; handlers: string[]; storesPreserved: boolean }> {
  if (!config.restartContext) {
    return { restarted: false, handlers: [], storesPreserved: false };
  }

  const { handlerDir, effectDir, discoverHandlers } = config.restartContext;

  // 1. Snapshot stores
  let storeSnapshot: Record<string, any[]> = {};
  if ('stateManager' in grammar && (grammar as any).stateManager) {
    storeSnapshot = (grammar as any).stateManager.snapshot();
  }

  // 2. Re-discover handlers
  const newHandlers = await discoverHandlers(handlerDir);
  const newEffects = await discoverHandlers(effectDir);

  // 3. Re-register on grammar (overwrites existing handlers with same name)
  if ('handlerRegistry' in grammar && (grammar as any).handlerRegistry) {
    const registry = (grammar as any).handlerRegistry;
    for (const [name, handler] of Object.entries(newHandlers)) {
      registry.registerHandler(name, handler);
    }
    for (const [name, handler] of Object.entries(newEffects)) {
      registry.registerEffectHandler(name, handler);
    }
  }

  // 4. Restore stores
  if ('stateManager' in grammar && (grammar as any).stateManager) {
    const sm = (grammar as any).stateManager;
    for (const [storeId, data] of Object.entries(storeSnapshot)) {
      sm.setAll(storeId, data);
    }
  }

  return {
    restarted: true,
    handlers: Object.keys(newHandlers),
    storesPreserved: Object.keys(storeSnapshot).length === 0 || 
      ('stateManager' in grammar && Object.keys((grammar as any).stateManager.snapshot()).length > 0),
  };
}
```

**4. `runtime/src/http.ts` — add POST /restart route**

In the route dispatcher, add:

```ts
// POST /restart
if (path === '/restart' && method === 'POST') {
  if (!app.restart) throw new Error('restart not supported by this app');
  return app.restart();
}
```

**5. `runtime/src/app-instance.ts` — add restart to Servable**

In `toServable()`, add:

```ts
restart: () => app.restart(),
```

**6. `agent/src/cli.ts` — add `vict restart` command**

```ts
case 'restart': return cmdRestart(args);

async function cmdRestart(args: string[]): Promise<void> {
  const result = await op.post<any>('/restart', {});
  print(result);
}
```

**7. `agent/src/operator.ts` — add restart method (optional, CLI can use post directly)**

The CLI can call `POST /restart` directly. But for consistency with the operator pattern, add a method:

```ts
async restart(): Promise<{ restarted: boolean; handlers: string[]; storesPreserved: boolean }> {
  return this.post('/restart', {});
}
```

Update the help text to include `vict restart`.

## What to check before fixing

1. Read `runtime/src/cli.ts` — understand how handlers are discovered and registered
2. Read `runtime/src/boot.ts` — understand the AppInstance structure and what's available on the grammar object
3. Read `runtime/src/types.ts` — find `BootConfig` and `Servable` interfaces
4. Read `runtime/src/http.ts` — understand the route pattern
5. Read `runtime/src/app-instance.ts` — find `toServable()` and the Servable interface
6. Read `lang-app/src/handler-registry.ts` — confirm `registerHandler` overwrites existing entries (it does — it's a `Map.set()`)
7. Read `lang-app/src/state.ts` — confirm `snapshot()` and `setAll()` exist (they do)

## Key insight: we're NOT re-booting the engine

The graph stays loaded. The grammar stays registered. The engine keeps running. We only:
- Re-read handler files from disk
- Re-register them on the existing handlerRegistry (overwrites old versions)
- Snapshot and restore store data

This is a **handler refresh**, not a full restart. The engine's live state (suspended gates, join collectors) is NOT preserved — those are runtime execution state that belongs to a specific flow execution. Only stores (persistent data) are preserved.

## Edge cases

1. **Handler file has a syntax error** — `discoverHandlers` already wraps imports in try/catch and warns. The old handler stays registered (it wasn't overwritten because the import failed). Log a warning in the restart response.

2. **Handler deleted from disk** — the old handler stays registered because `discoverHandlers` only returns files that exist. The deleted handler is still in the registry. This is acceptable — a full restart would have the same behavior. Consider adding a `clearHandlers()` method to HandlerRegistry if this becomes a problem.

3. **No handlers directory** — `discoverHandlers` returns empty object. No handlers registered. Restart succeeds with empty handler list.

4. **Store added via live edit** — stores added via `POST /edit` are in the engine but may not be in the grammar's stateManager. Check if `stateManager.snapshot()` captures edit-added stores. If not, also read stores from the engine's state.

## Tests to write

### Restart endpoint

```ts
it('POST /restart reloads handlers and preserves stores', async () => {
  // Boot with a handler
  // Execute → store has data
  const stateBefore = await op.readState();
  const storeData = stateBefore.dataStores['some-store'];
  expect(storeData.length).toBeGreaterThan(0);

  // Modify handler file on disk
  // ...

  // Restart
  const result = await op.restart();
  expect(result.restarted).toBe(true);
  expect(result.storesPreserved).toBe(true);

  // Verify stores still have data
  const stateAfter = await op.readState();
  expect(stateAfter.dataStores['some-store']).toEqual(storeData);
});

it('restart picks up new handler', async () => {
  // Create a new handler file on disk
  // Restart
  const result = await op.restart();
  expect(result.handlers).toContain('new-handler');

  // Verify the handler works
  // ...
});

it('restart picks up modified handler', async () => {
  // Modify an existing handler file
  // Restart
  // Execute → verify new behavior
});

it('restart with no handler changes is idempotent', async () => {
  const result1 = await op.restart();
  const result2 = await op.restart();
  expect(result1.restarted).toBe(true);
  expect(result2.restarted).toBe(true);
});
```

### CLI

```ts
it('vict restart returns success', () => {
  const output = JSON.parse(cli('restart'));
  expect(output.restarted).toBe(true);
  expect(output.storesPreserved).toBe(true);
});
```

## Verify manually

```bash
# Start server
npx tsx runtime/src/cli.ts ./test-app --port=4321

# Build a flow with a store
vict add-piece test-source source --does "Test" --kind tap --field input
vict add-piece test-handler function --does "Test" --handler test-handler
vict add-piece test-store store --does "Test data"
vict add-wire test-source test-handler --carries data
vict add-wire test-handler test-store --carries data

# Create handler, restart, execute
cat > test-app/handlers/test-handler.ts << 'EOF'
export async function handler(payload: any) {
  return { processed: payload.input };
}
EOF

vict restart
vict execute test-source --payload '{"input":"hello"}'
vict stores  # should show data

# Modify the handler
cat > test-app/handlers/test-handler.ts << 'EOF'
export async function handler(payload: any) {
  return { processed: payload.input, version: 2 };
}
EOF

vict restart
vict execute test-source --payload '{"input":"world"}'
vict stores  # should show data from BOTH executions (preserved + new)
```

## Also update the guide

In `lang-app/grammar.yaml`, update the add-handler procedure to mention `vict restart`:

```yaml
- title: Restarting after handler changes
  content: |
    After creating or editing handler files, use `vict restart` to reload handlers.
    Store data is preserved across restarts. The graph and grammar stay loaded.
    Only handlers are refreshed.
```

## Run after fixing

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/agent && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/lang-app && npm test
```

All tests must pass. No regressions.

## What NOT to do

- Do NOT re-boot the engine — the graph, grammar, and engine stay loaded. Only handlers are refreshed.
- Do NOT try to preserve gate suspension state or join collectors — those are runtime execution state. Only stores (persistent data) are preserved.
- Do NOT add a file watcher — this is a manual restart triggered by the agent. Auto-reload (file watchers) is a future enhancement.
- Do NOT clear the event log on restart — keep the history for debugging.
- Do NOT make restart synchronous — handler discovery reads files and imports modules, which is async.
- Do NOT fail the restart if one handler file has a syntax error — skip it, warn about it, continue with the others.
