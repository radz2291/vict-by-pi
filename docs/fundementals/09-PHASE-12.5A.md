# Phase 12.5-A — CLI Surface Implementation

## Before you start

1. Phase 12 passed. The operator works. The behavior fix and edge counter fix are applied.
2. Read `agent/src/operator.ts` and `agent/src/types.ts` — every CLI command maps 1:1 to an operator method.
3. Read `runtime/src/cli.ts` — understand the existing CLI pattern for booting the server.

## What you're building

A CLI called `vict` that exposes every operator method as a bash command. Agents work through bash — this is their native interface to Vict.

The CLI is a **thin shell** over the operator. No logic. No validation. No transformation. Argument parsing → operator call → print result. The operator does all the work.

## Architecture

### Location: `agent/src/cli.ts`

The CLI lives in the agent package, alongside the operator it wraps. It's a single file.

The runtime already has `runtime/src/cli.ts` for **booting the server**. This new CLI is for **interacting with a running server**. Two different purposes, two different entry points. Unifying them into one `vict` binary can happen later — for now, keep them separate.

Usage:
```bash
# Boot the server (existing):
npx tsx runtime/src/cli.ts ./my-app --port=4321

# Interact with the running server (NEW):
npx tsx agent/src/cli.ts brief --port=4321
npx tsx agent/src/cli.ts add-piece search-input source --does "Search input" --port=4321
```

### The command map

Every operator method → one CLI command:

| Command | Operator method | Arguments |
|---|---|---|
| `brief` | `operator.brief()` | none |
| `state` | `operator.readState()` | none |
| `graph` | `operator.readGraph()` | none |
| `trace <id>` | `operator.trace(id)` | `id` positional |
| `add-piece <id> <type>` | `operator.addPiece(...)` | `--does`, `--handler`, `--behavior`, `--input`, `--output`, `--kind`, `--field`, `--over`, `--as` |
| `add-wire <from> <to>` | `operator.addWire(...)` | `--carries`, `--flow`, `--error`, `--condition` |
| `remove-piece <id>` | `operator.removePiece(id)` | `id` positional |
| `remove-wire <from> <to>` | `operator.removeWire(from, to)` | two positional args |
| `test <id>` | `operator.test(id, payload)` | `id` positional, `--payload` or stdin |
| `execute <id>` | `operator.execute(id, payload)` | `id` positional, `--payload` or stdin |
| `check` | `operator.check(yaml)` | `--yaml` or stdin |
| `resume-gate <id>` | `operator.resumeGate(id, payload, condition)` | `id` positional, `--payload` or stdin, `--condition` |
| `event-log` | `operator.readEventLog()` | none |
| `clear-log` | `operator.clearEventLog()` | none |

Global flags:
- `--port <number>` — server port (default: 4321)
- `--host <string>` — server host (default: localhost)
- `--format <json\|compact>` — output format (default: json)
- `--help` — show help

### Implementation approach

Use Node.js built-in argument parsing. No external dependencies — no commander, no yargs. The pattern from `runtime/src/cli.ts` already does manual arg parsing. Follow the same style.

```ts
#!/usr/bin/env node

import { Operator } from './operator.js';

// ── Parse global args ─────────────────────────────────────

const args = process.argv.slice(2);
let port = 4321;
let host = 'localhost';
let format = 'json';

// Find global flags and the command
let command: string | null = null;
const commandArgs: string[] = [];

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--port') { port = parseInt(args[++i], 10); continue; }
  if (arg.startsWith('--port=')) { port = parseInt(arg.split('=')[1], 10); continue; }
  if (arg === '--host') { host = args[++i]; continue; }
  if (arg.startsWith('--host=')) { host = arg.split('=')[1]; continue; }
  if (arg === '--format') { format = args[++i]; continue; }
  if (arg.startsWith('--format=')) { format = arg.split('=')[1]; continue; }
  if (arg === '--help' || arg === '-h') { printHelp(); process.exit(0); }
  if (!arg.startsWith('-') && !command) { command = arg; continue; }
  commandArgs.push(arg);
}

if (!command) { printHelp(); process.exit(1); }

// ── Create operator and run command ───────────────────────

const baseUrl = `http://${host}:${port}`;
const op = new Operator(baseUrl);

runCommand(command, commandArgs).catch(err => {
  console.error(JSON.stringify({ error: err.message }));
  process.exit(1);
});
```

### Command implementations

Each command is a function that parses its args, calls the operator, prints the result.

```ts
async function runCommand(cmd: string, args: string[]): Promise<void> {
  switch (cmd) {
    case 'brief': return cmdBrief(args);
    case 'state': return cmdState(args);
    case 'graph': return cmdGraph(args);
    case 'trace': return cmdTrace(args);
    case 'add-piece': return cmdAddPiece(args);
    case 'add-wire': return cmdAddWire(args);
    case 'remove-piece': return cmdRemovePiece(args);
    case 'remove-wire': return cmdRemoveWire(args);
    case 'test': return cmdTest(args);
    case 'execute': return cmdExecute(args);
    case 'check': return cmdCheck(args);
    case 'resume-gate': return cmdResumeGate(args);
    case 'event-log': return cmdEventLog(args);
    case 'clear-log': return cmdClearLog(args);
    default:
      console.error(JSON.stringify({ error: `Unknown command: ${cmd}` }));
      process.exit(1);
  }
}
```

### Argument parsing pattern for commands

Use a consistent helper pattern:

```ts
function parseArgs(args: string[]): Record<string, string | boolean> {
  const result: Record<string, string | boolean> = {};
  const positional: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      if (arg.includes('=')) {
        result[key.split('=')[0]] = key.split('=').slice(1).join('=');
      } else if (i + 1 < args.length && !args[i + 1].startsWith('-')) {
        result[key] = args[++i];
      } else {
        result[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }

  return { ...result, _positional: positional };
}
```

### Key command implementations

**`brief`** — simplest, no args:
```ts
async function cmdBrief(args: string[]): Promise<void> {
  const result = await op.brief();
  print(result);
}
```

**`add-piece`** — most complex, many options:
```ts
async function cmdAddPiece(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id, type] = parsed._positional;

  if (!id || !type) {
    console.error(JSON.stringify({ error: 'Usage: vict add-piece <id> <type> [--does <desc>] [--handler <name>] [--behavior <json>] [--input <contract>] [--output <contract>]' }));
    process.exit(1);
  }

  const piece: any = { id, type, does: parsed.does || '' };
  if (parsed.handler) piece.handler = parsed.handler;
  if (parsed.input) piece.input = parsed.input;
  if (parsed.output) piece.output = parsed.output;
  if (parsed.behavior) {
    try {
      piece.behavior = JSON.parse(parsed.behavior as string);
    } catch {
      console.error(JSON.stringify({ error: 'Invalid JSON in --behavior' }));
      process.exit(1);
    }
  }
  // Type-specific properties
  if (parsed.kind) piece.kind = parsed.kind;
  if (parsed.field) piece.field = parsed.field;
  if (parsed.over) piece.over = parsed.over;
  if (parsed.as) piece.as = parsed.as;

  const result = await op.addPiece(piece);
  print(result);
}
```

**`add-wire`** — moderate complexity:
```ts
async function cmdAddWire(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [from, to] = parsed._positional;

  if (!from || !to) {
    console.error(JSON.stringify({ error: 'Usage: vict add-wire <from> <to> [--carries <name>] [--flow <name>] [--error] [--condition <value>]' }));
    process.exit(1);
  }

  const result = await op.addWire({
    from,
    to,
    carries: (parsed.carries as string) || 'data',
    flow: parsed.flow as string,
    error: parsed.error === true,
    condition: parsed.condition as string,
  });
  print(result);
}
```

**`test` and `execute`** — payload from flag or stdin:
```ts
async function cmdTest(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id] = parsed._positional;

  if (!id) {
    console.error(JSON.stringify({ error: 'Usage: vict test <id> [--payload <json>]' }));
    process.exit(1);
  }

  const payload = await readPayload(parsed);
  const result = await op.test(id, payload);
  print(result);
}

async function cmdExecute(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id] = parsed._positional;

  if (!id) {
    console.error(JSON.stringify({ error: 'Usage: vict execute <id> [--payload <json>]' }));
    process.exit(1);
  }

  const payload = await readPayload(parsed);
  const result = await op.execute(id, payload);
  print(result);
}

async function readPayload(parsed: Record<string, any>): Promise<any> {
  if (parsed.payload) {
    try {
      return JSON.parse(parsed.payload as string);
    } catch {
      console.error(JSON.stringify({ error: 'Invalid JSON in --payload' }));
      process.exit(1);
    }
  }
  // Read from stdin if available
  if (!process.stdin.isTTY) {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) {
      chunks.push(chunk);
    }
    const input = Buffer.concat(chunks).toString().trim();
    if (input) {
      try {
        return JSON.parse(input);
      } catch {
        console.error(JSON.stringify({ error: 'Invalid JSON from stdin' }));
        process.exit(1);
      }
    }
  }
  return {};
}
```

**`resume-gate`**:
```ts
async function cmdResumeGate(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id] = parsed._positional;

  if (!id) {
    console.error(JSON.stringify({ error: 'Usage: vict resume-gate <id> [--payload <json>] [--condition <value>]' }));
    process.exit(1);
  }

  const payload = await readPayload(parsed);
  const result = await op.resumeGate(id, payload, parsed.condition as string);
  print(result);
}
```

**All other commands** — straightforward:

```ts
async function cmdState(args: string[]): Promise<void> {
  print(await op.readState());
}

async function cmdGraph(args: string[]): Promise<void> {
  const yaml = await op.readGraph();
  // graph returns raw YAML, print it directly
  console.log(yaml);
}

async function cmdTrace(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id] = parsed._positional;
  if (!id) {
    console.error(JSON.stringify({ error: 'Usage: vict trace <id>' }));
    process.exit(1);
  }
  print(await op.trace(id));
}

async function cmdRemovePiece(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id] = parsed._positional;
  if (!id) {
    console.error(JSON.stringify({ error: 'Usage: vict remove-piece <id>' }));
    process.exit(1);
  }
  print(await op.removePiece(id));
}

async function cmdRemoveWire(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [from, to] = parsed._positional;
  if (!from || !to) {
    console.error(JSON.stringify({ error: 'Usage: vict remove-wire <from> <to>' }));
    process.exit(1);
  }
  print(await op.removeWire(from, to));
}

async function cmdCheck(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const yaml = parsed.yaml as string || await readStdin();
  if (!yaml) {
    console.error(JSON.stringify({ error: 'Usage: vict check [--yaml <yaml>]' }));
    process.exit(1);
  }
  print(await op.check(yaml));
}

async function cmdEventLog(args: string[]): Promise<void> {
  print(await op.readEventLog());
}

async function cmdClearLog(args: string[]): Promise<void> {
  await op.clearEventLog();
  print({ cleared: true });
}
```

### Output formatting

```ts
function print(result: any): void {
  if (format === 'compact') {
    // Compact: one line per top-level key
    if (typeof result !== 'object' || result === null) {
      console.log(result);
      return;
    }
    for (const [key, value] of Object.entries(result)) {
      console.log(`${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`);
    }
  } else {
    // Default: pretty-printed JSON
    console.log(JSON.stringify(result, null, 2));
  }
}
```

### Help text

```ts
function printHelp(): void {
  console.log(`Usage: vict <command> [options]

Commands:
  brief                          Learn the app (types, behaviors, connections, guide)
  state                          Full app state (pieces, stores, events)
  graph                          Current graph as YAML
  trace <id>                     Trace graph from a piece
  add-piece <id> <type>          Add a new piece
  add-wire <from> <to>           Connect two pieces
  remove-piece <id>              Remove a piece
  remove-wire <from> <to>        Remove a wire
  test <id> [--payload <json>]   Test a piece in isolation
  execute <id> [--payload <json>] Run a full flow
  check [--yaml <yaml>]          Validate a blueprint
  resume-gate <id> [--condition <val>]  Resume a suspended gate
  event-log                      Read the event log
  clear-log                      Clear the event log

Global options:
  --port <number>                Server port (default: 4321)
  --host <string>                Server host (default: localhost)
  --format <json|compact>        Output format (default: json)
  --help                         Show this help

Add-piece options:
  --does <desc>                  Description
  --handler <name>               Handler name
  --behavior <json>              Behavior config as JSON object
  --input <contract>             Input contract name
  --output <contract>            Output contract name
  --kind <value>                 Source kind (tap, etc.)
  --field <value>                Source field
  --over <value>                 Fan over field
  --as <value>                   Fan as field

Add-wire options:
  --carries <name>               Wire carries name (default: data)
  --flow <name>                  Flow scope
  --error                        Mark as error wire
  --condition <value>            Gate condition

Payload:
  --payload <json>               JSON payload for test/execute/resume-gate
  stdin                          Read JSON payload from stdin if not a TTY

Examples:
  vict brief
  vict add-piece search-input source --does "Search input" --kind tap --field query
  vict add-wire search-input run-search --carries data
  vict test search-input --payload '{"query":"hello"}'
  vict execute search-input --payload '{"query":"hello"}'
  vict trace run-search
  vict resume-gate wait-for-manager --condition approved --payload '{"approved":true}'
  echo '{"query":"test"}' | vict execute search-input
`);
}
```

## Implementation steps

### Step 1: Create `agent/src/cli.ts`

Single file. Follow the structure above. Include:
- Shebang line `#!/usr/bin/env node`
- Global arg parsing (--port, --host, --format, --help)
- Command routing (switch statement)
- Per-command arg parsing and operator calls
- Output formatting (json and compact)
- Help text
- Stdin reading for payload

### Step 2: Test it manually

```bash
# Start a test server
npx tsx runtime/src/cli.ts ./some-app --port=4321

# In another terminal, test every command:
npx tsx agent/src/cli.ts brief --port=4321
npx tsx agent/src/cli.ts state --port=4321
npx tsx agent/src/cli.ts graph --port=4321
npx tsx agent/src/cli.ts add-piece test-source source --does "Test" --port=4321
npx tsx agent/src/cli.ts add-wire test-source test-fn --carries data --port=4321
npx tsx agent/src/cli.ts trace test-source --port=4321
npx tsx agent/src/cli.ts test test-source --payload '{"input":"hello"}' --port=4321
npx tsx agent/src/cli.ts event-log --port=4321
npx tsx agent/src/cli.ts clear-log --port=4321
npx tsx agent/src/cli.ts remove-wire test-source test-fn --port=4321
npx tsx agent/src/cli.ts remove-piece test-source --port=4321

# Test stdin payload:
echo '{"query":"hello"}' | npx tsx agent/src/cli.ts test search-input --port=4321

# Test error handling:
npx tsx agent/src/cli.ts nonexistent-command --port=4321
npx tsx agent/src/cli.ts trace --port=4321  # missing id
npx tsx agent/src/cli.ts add-piece --port=4321  # missing id and type
```

### Step 3: Update package.json (optional, can be done later)

If you want `vict` as a bin command:

```json
{
  "bin": {
    "vict": "./src/cli.ts"
  }
}
```

This is not required for Phase 12.5. Agents can run it with `npx tsx agent/src/cli.ts`. The bin entry is a nice-to-have for later.

## Tests to write

### CLI smoke tests (in `agent/tests/cli.test.ts`)

These tests start a real server and run CLI commands against it. Use the existing test infrastructure from `agent/tests/`.

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { boot } from '@vict/runtime';
import { serve } from '@vict/runtime/http';
import { execSync } from 'child_process';

// Boot a test server once for all tests
// Each test runs CLI commands via execSync

describe('vict CLI', () => {
  let port: number;
  let server: any;

  beforeAll(async () => {
    // Boot a minimal test app
    // ... (use existing test app setup from operator tests)
    port = server.port;
  });

  afterAll(async () => {
    server.close();
  });

  const cli = (cmd: string) =>
    execSync(`npx tsx agent/src/cli.ts ${cmd} --port=${port}`, { encoding: 'utf-8' });

  it('brief returns grammar data', () => {
    const output = JSON.parse(cli('brief'));
    expect(output.types).toBeDefined();
    expect(output.behaviors).toBeDefined();
    expect(output.connections).toBeDefined();
  });

  it('add-piece + trace + remove works', () => {
    const addResult = JSON.parse(cli('add-piece test-src source --does "Test"'));
    expect(addResult.applied).toBe(true);

    const traceResult = JSON.parse(cli('trace test-src'));
    expect(traceResult.pieceId).toBe('test-src');

    const removeResult = JSON.parse(cli('remove-piece test-src'));
    expect(removeResult.applied).toBe(true);
  });

  it('add-wire + remove-wire works', () => {
    cli('add-piece a source --does "A"');
    cli('add-piece b function --does "B"');
    const add = JSON.parse(cli('add-wire a b --carries data'));
    expect(add.applied).toBe(true);

    const remove = JSON.parse(cli('remove-wire a b'));
    expect(remove.applied).toBe(true);
  });

  it('test with payload', () => {
    const result = JSON.parse(cli('test test-src --payload \'{"x":1}\''));
    expect(result.pieceId).toBeDefined();
  });

  it('execute with stdin payload', () => {
    const result = JSON.parse(
      execSync(`echo '{"x":1}' | npx tsx agent/src/cli.ts execute test-src --port=${port}`, { encoding: 'utf-8' })
    );
    expect(result.success).toBeDefined();
  });

  it('graph returns YAML', () => {
    const output = cli('graph');
    expect(output).toContain('pieces:');
  });

  it('state returns app state', () => {
    const output = JSON.parse(cli('state'));
    expect(output.pieces).toBeDefined();
  });

  it('event-log + clear-log works', () => {
    cli('clear-log');
    const before = JSON.parse(cli('event-log'));
    expect(before).toEqual([]);
  });

  it('unknown command returns error', () => {
    expect(() => cli('nonexistent')).toThrow(/Unknown command/);
  });

  it('missing required arg returns error', () => {
    expect(() => cli('trace')).toThrow(/Usage/);
  });

  it('--format compact produces compact output', () => {
    const output = cli('brief --format compact');
    expect(output).toContain('types:');
  });
});
```

## What NOT to do

- Do NOT add external dependencies — no commander, no yargs, no chalk. Use Node.js built-ins only. The CLI must stay zero-dependency beyond what the agent package already has.
- Do NOT add logic beyond arg parsing and operator calls — the CLI is a shell, not a brain.
- Do NOT cache or maintain state between commands — every invocation is a fresh process.
- Do NOT pretty-print or colorize output — JSON only. Agents parse JSON, not colored text. The `compact` format is for quick human scanning, not for agents.
- Do NOT add completion scripts, man pages, or shell integration — that's future polish.
- Do NOT merge with the server boot CLI (`runtime/src/cli.ts`) — that's a separate concern for later.
- Do NOT add a `--verbose` flag — if something fails, the error message is enough. If the agent needs more detail, it reads the source.
- Do NOT add commands that don't map to operator methods — the CLI surface IS the operator surface. One-to-one.

## Run after implementation

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/agent && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test
```

All tests must pass. No regressions.
