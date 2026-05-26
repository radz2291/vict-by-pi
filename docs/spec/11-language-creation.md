# @vict — Language Creation Guide

## What This Is

A complete guide for creating new Vict language modules. Read this before building any language.

The framework provides tools with defined contracts. This guide teaches you how to fulfill those contracts for a new domain. Combined with `vict language-validate` for mechanical checking and `vict languages` / `vict language <id>` for reference, you have everything needed to create a working language module.

---

## Section 1: What a Language Is

**Grammar** = `grammar.yaml`. Pure data. Types, connections, contracts, behaviors, guide. Declares "what exists."

**Language** = grammar + processors. A `LanguageModule` implementation in TypeScript. Code that makes types do something when activated. Declares "what happens."

Every language is a folder:

```
lang-<name>/
  grammar.yaml       ← the grammar (required)
  package.json       ← depends on @vict/engine + @vict/grammar only
  tsconfig.json      ← ESM, ES2022

  src/
    grammar.ts       ← wires grammar + processors into a LanguageModule (required)
    processors/      ← one file per type (required)
      <type>.ts
    behaviors.ts     ← optional: built-in behavior implementations
    types.ts         ← optional: language-specific interfaces
    index.ts         ← exports
```

**File count:** A minimal language is 4 files: `grammar.yaml`, `src/grammar.ts`, `src/processors/` (minimum 1), `src/index.ts`.

---

## Section 2: The LanguageModule Contract

The framework requires every language to implement this interface:

```ts
interface LanguageModule {
  id: string;                                    // matches grammar.yaml name
  grammar: ParsedGrammar;                        // parsed grammar data
  processNode(node, payload, ctx): Promise<ProcessResult>;  // what happens when data arrives
  processError(node, error): Promise<ErrorResult>;           // what happens on failure
}
```

### ProcessResult

What a processor returns:

```ts
interface ProcessResult {
  result: any;           // the output data
  targets: Target[];     // where to deliver next
  deliveryMode?: 'sequential' | 'parallel' | 'suspended' | 'collected';
  gateId?: string;       // for suspended mode
  timeout?: number;      // for suspended mode (seconds)
  expectCount?: number;  // for collected mode
}

interface Target {
  edgeId: string;        // the edge to deliver through
  payload: any;          // the data to deliver
}
```

### ErrorResult

What error handling returns:

```ts
interface ErrorResult {
  action: 'stop' | 'retry' | 'skip';
  targets?: Target[];    // optional: route error to error wires
}
```

### The ctx parameter

Processors receive a context object with:

| Field | What it provides |
|---|---|
| `ctx.pieces` | Map of piece data (id, type, properties, does) |
| `ctx.getOutgoing(id)` | Edges leaving a piece |
| `ctx.getIncoming(id)` | Edges arriving at a piece |
| `ctx.handlerRegistry` | Named handler lookup (if your language uses handlers) |
| `ctx.stateManager` | Store read/write (if your language uses stores) |

You can add language-specific fields to ctx during boot via the `BootableGrammar` lifecycle.

---

## Section 3: grammar.yaml Format

### Required sections

```yaml
grammar:
  name: my-language      # Required. Must be unique across ALL loaded languages.
  types:                 # Required. At least one type.
    - name: ...          # Required. Unique within this language.
      description: ...   # Recommended. Shown to agents via vict brief.
      connectsTo: [...]  # Required. Which types this can connect to.
```

### Optional sections

```yaml
  effects:               # Effects (pre/wrap/post processing hooks)
    - name: ...
      phase: pre|wrap|post
      description: ...

  contracts:             # Named data shapes for validation
    - name: ...
      fields:
        - name: ...
          type: string|number|boolean|object|array
          required: true|false
          values: [...]  # optional: constrained values

  behaviors:             # Built-in behavior definitions
    - name: ...
      description: ...
      fields:            # optional: behavior field schema
        - name: ...
          type: ...
          required: true|false
          description: ...

  guide:                 # Agent-facing documentation
    procedures:
      add-handler:
        steps: [...]
        pitfalls: [...]
    rules: [...]
    edge-properties:
      carries:
        type: string
        description: ...
```

### What happens if sections are missing

| Missing | Effect |
|---|---|
| `name` | Parse error. Language won't load. |
| `types` | Parse error. Language won't load. |
| `description` on a type | Agents see empty description. Works but less useful. |
| `connectsTo` on a type | Defaults to empty array. Type can't connect to anything. |
| `contracts` | No contract validation. Handlers can return anything. |
| `behaviors` | No built-in behaviors. Everything needs custom handlers. |
| `guide` | Agents get no procedures or rules for this language. |

---

## Section 4: Designing Types

### How to discover types from a domain

1. **What are the nouns?** — Tables, queries, signals, positions, devices, messages. These are type candidates.
2. **What are the verbs?** — Create, transform, filter, route, store, notify. These are behaviors or handlers, NOT types.
3. **What are the lifecycle stages?** — Input → processing → output → storage. Each stage is a type.
4. **What are the delivery patterns?** — One-at-a-time (sequential), parallel (fan), waiting (gate), collecting (join). Each pattern may need a dedicated type.

### What makes a good type

- It has a **distinct role** in the graph (entry point, processing, storage, exit, splitting, merging, waiting)
- It has a **clear transformation** — input comes in, something specific happens, output goes out
- It **connects to other types** in a meaningful way
- Its processor does **one coherent thing**

### What makes a bad type

- It's a **configuration variant** of another type → use properties instead
- It exists to **work around a missing behavior** → add a behavior instead
- It does the **same thing** as another type with different naming → unify them
- Its processor is a **thin wrapper** that just passes data through → use an existing type

### How many types

| Count | Signal |
|---|---|
| 1–2 | Domain probably doesn't need a separate language. Use existing types. |
| 3–5 | Focused domain. Good for specific integrations (IoT, trading, email). |
| 6–10 | General-purpose language. Good for broad domains (app flows, data pipelines). |
| 11+ | Likely too granular. Consider merging types or using properties for variants. |

**Existing examples:**
- lang-app: 8 types — general-purpose application flows
- lang-ai: 4 types — focused AI chat domain
- lang-space: 3 types — minimal spatial layout

### Connection design rules

1. Every type connects to **at least one** other type (except terminal/sink types)
2. Connections are **directional**: "A connects to B" means data flows A → B
3. **Self-connections** are valid (function → function for chaining, agent → agent for multi-step)
4. **Cross-scope** connections (stores readable across flows) should be marked if relevant
5. Don't connect to types that don't exist yet — `connectsTo` must reference types within the same grammar

### Common type patterns

These patterns appear across domains. Use them as starting points:

| Pattern | Types | Purpose |
|---|---|---|
| **Pipeline** | source → processor → sink | Input → transform → output |
| **Stateful** | source → processor → store → processor | Input → process → persist → read back |
| **Fan-out** | source → fan → processor → join → sink | Input → split → parallel → collect → output |
| **Gate** | source → processor → gate → processor | Input → prepare → wait → continue |
| **Error handling** | processor → error-handler (error wire) | Processing → catch failure → handle |

---

## Section 5: Designing Contracts

### When to use contracts

- Data flowing between types has a **specific, stable shape**
- Output **validation matters** — handler must produce the right fields
- Agents need to understand **what data flows** through a wire

### When NOT to use contracts

- Data is **free-form** or varies widely between pieces
- Every piece produces a **different shape** and validation would be noise
- The language is **prototyping** — add contracts later when patterns stabilize

### Field design rules

- **Required fields** for what consumers absolutely need
- **Optional fields** for what might be present
- **Values constraints** when the field has a known set of options
- Keep contracts **small** — 3–7 fields. Larger contracts suggest the type is doing too much.

### Example

```yaml
contracts:
  - name: query-request
    fields:
      - name: table
        type: string
        required: true
      - name: filter
        type: object
        required: false
      - name: limit
        type: number
        required: false
```

---

## Section 6: Choosing Delivery Modes

| Mode | When to use | Processor returns |
|---|---|---|
| **sequential** | Default. One target at a time. Most processing. | `{ result, targets }` |
| **parallel** | Split across an array, process all simultaneously. Fan-out. | `{ result, targets, deliveryMode: 'parallel' }` |
| **suspended** | Wait for external event or timeout. Approval gates, webhooks. | `{ result, targets, deliveryMode: 'suspended', gateId, timeout }` |
| **collected** | Accumulate N signals, emit when all arrive. Join patterns. | `{ result, targets, deliveryMode: 'collected', expectCount }` |

Most types use sequential. Only introduce other modes when the domain genuinely needs them.

---

## Section 7: Implementing Processors

### Basic processor pattern

```ts
// processors/my-type.ts
import type { EngineNode, ProcessResult, Target } from '@vict/engine';

export async function processMyType(
  node: EngineNode,
  payload: any,
  ctx: any
): Promise<ProcessResult> {
  const piece = ctx.pieces.get(node.id);
  if (!piece) return { result: payload, targets: [] };

  // 1. Get configuration from piece properties
  const config = piece.properties;

  // 2. Do the work
  const result = /* transform payload */;

  // 3. Build targets (where to deliver next)
  const targets = buildTargets(node.id, result, ctx);

  return { result, targets };
}
```

### The buildTargets helper

Every processor needs this. It maps outgoing edges to delivery targets:

```ts
function buildTargets(pieceId: string, result: any, ctx: any): Target[] {
  const outgoing = ctx.getOutgoing(pieceId);
  return outgoing.map(edge => ({
    edgeId: edge.id,
    payload: result,
  }));
}
```

### Error handling pattern

Wrap the work in try/catch. Route errors to error wires if they exist:

```ts
try {
  // do the work
  const result = /* ... */;
  return { result, targets: buildTargets(node.id, result, ctx) };
} catch (err) {
  const errorWires = ctx.getOutgoing(node.id).filter(e => e.properties?.error);
  if (errorWires.length > 0) {
    const errorSignal = {
      pieceId: node.id,
      error: err instanceof Error ? err.message : String(err),
      payload,
      timestamp: new Date().toISOString(),
    };
    return {
      result: errorSignal,
      targets: errorWires.map(w => ({ edgeId: w.id, payload: errorSignal })),
    };
  }
  throw err; // no error wire → flow stops
}
```

### Conditional routing pattern

Some processors route to different targets based on conditions:

```ts
const targets = ctx.getOutgoing(node.id).map(edge => {
  const condition = edge.properties?.on;
  // Only include if no condition, or condition matches
  if (!condition || condition === branchName) {
    return { edgeId: edge.id, payload: result };
  }
  return null;
}).filter(Boolean);
```

---

## Section 8: Wiring grammar.ts

### Basic pattern

```ts
// src/grammar.ts
import { readFileSync } from 'fs';
import { parseGrammar } from '@vict/grammar';
import type { LanguageModule } from '@vict/grammar';
import type { EngineNode, ProcessResult } from '@vict/engine';
import { processTypeA } from './processors/type-a.js';
import { processTypeB } from './processors/type-b.js';

const grammarYaml = readFileSync(new URL('../grammar.yaml', import.meta.url), 'utf-8');

export function createMyLanguage(): LanguageModule {
  const grammar = parseGrammar(grammarYaml);

  return {
    id: 'my-language',  // MUST match grammar.yaml name
    grammar,

    async processNode(node: EngineNode, payload: any, ctx: any): Promise<ProcessResult> {
      const piece = ctx.pieces.get(node.id);
      if (!piece) return { result: payload, targets: [] };

      switch (piece.type) {
        case 'type-a':  return processTypeA(node, payload, ctx);
        case 'type-b':  return processTypeB(node, payload, ctx);
        default:        return { result: payload, targets: [] };
      }
    },

    async processError(node: EngineNode, error: any) {
      return { action: 'stop' };
    },
  };
}
```

### Rules

1. **Every type** in grammar.yaml MUST have a case in the switch — no silent drops
2. The `id` MUST match `grammar.yaml` name field exactly
3. `processError` can default to `{ action: 'stop' }` for simple languages
4. Dependencies: **only** `@vict/engine` and `@vict/grammar`. Never `@vict/runtime`. Never other language modules.
5. Read the grammar.yaml using `readFileSync(new URL('../grammar.yaml', import.meta.url))` — works regardless of CWD

### package.json

```json
{
  "name": "@vict/lang-mything",
  "version": "0.1.0",
  "type": "module",
  "main": "src/index.ts",
  "scripts": {
    "test": "vitest run"
  },
  "dependencies": {
    "@vict/engine": "file:../engine",
    "@vict/grammar": "file:../grammar"
  },
  "devDependencies": {
    "vitest": "^3.0.0",
    "typescript": "^5.0.0"
  }
}
```

---

## Section 9: Test Patterns

### Per-processor tests (minimum)

| Test type | What it verifies |
|---|---|
| Happy path | Valid input → expected output + targets |
| Error path | Bad input → error signal or thrown error |
| Edge case | Empty payload, missing properties, unexpected data |

### Test count guide

| Language complexity | Tests per type | Total (for 5 types) |
|---|---|---|
| Simple (passthrough, routing) | 3–5 | 15–25 |
| Medium (transforms, handlers) | 8–15 | 40–75 |
| Complex (state, delivery modes) | 15–25 | 75–125 |

**Existing examples:**
- lang-app: 175 tests for 8 types (avg ~22/type)
- lang-ai: 28 tests for 4 types (avg ~7/type)

**Minimum: 5 tests per type. Target: 10–20 for production languages.**

### Test template

```ts
import { describe, it, expect } from 'vitest';
import { processMyType } from './my-type.js';
// import mock context builder

describe('my-type processor', () => {
  it('processes valid input and returns targets', async () => {
    const node = { id: 'test', type: 'my-type', properties: {} };
    const payload = { field: 'value' };
    const ctx = mockCtx({ pieces: new Map([['test', { id: 'test', type: 'my-type', properties: {} }]]) });

    const result = await processMyType(node, payload, ctx);

    expect(result.result).toBeDefined();
    expect(result.targets).toHaveLength(1);
  });

  it('handles missing piece gracefully', async () => {
    const result = await processMyType(node, {}, { pieces: new Map() });
    expect(result.result).toBeDefined();
    expect(result.targets).toHaveLength(0);
  });

  it('routes errors to error wires when present', async () => {
    // ... test error handling
  });
});
```

### Integration test pattern

Test 2–3 connected pieces in sequence:

```ts
it('flows from type-a through type-b to output', async () => {
  // Process type-a
  const resultA = await processTypeA(nodeA, payload, ctx);
  // Feed type-a output to type-b
  const resultB = await processTypeB(nodeB, resultA.result, ctx);
  // Verify final output
  expect(resultB.result).toMatchObject({ expected: 'shape' });
});
```

---

## Section 10: Validation Checklist

Before a language is "done," verify:

- [ ] `grammar.yaml` parses without errors
- [ ] `vict language-validate --yaml '<grammar>'` passes with no errors
- [ ] Every type has a processor file in `src/processors/`
- [ ] `src/grammar.ts` wires every type in the switch statement
- [ ] `package.json` depends only on `@vict/engine` and `@vict/grammar`
- [ ] No imports from `@vict/runtime` or other language modules
- [ ] Type names don't collide with existing languages (check `vict languages`)
- [ ] At least 5 tests per type pass (`npm test`)
- [ ] A simple flow through 2–3 pieces executes successfully
- [ ] `vict brief` shows the language's types correctly when loaded
- [ ] `vict language <id>` shows full detail correctly
- [ ] `vict execute` runs a flow end-to-end using the new language

---

## Section 11: Technical Exploration Map

When you need to understand a concept deeply, read these files:

| Concept | File |
|---|---|
| The shared vocabulary | `engine/src/types.ts` |
| How delivery works | `engine/src/runtime.ts` |
| How the engine boots grammars | `engine/src/engine.ts` |
| How live editing works | `engine/src/editor.ts` |
| How the runtime boots apps | `runtime/src/boot.ts` |
| How multi-language merges | `runtime/src/multi-boot.ts` |
| How the HTTP surface routes | `runtime/src/http.ts` |
| **Simplest processor** | `lang-app/src/processors/source.ts` |
| Complex processor (behaviors + handlers + errors) | `lang-app/src/processors/function.ts` |
| Fan processor (parallel delivery) | `lang-app/src/processors/fan.ts` |
| Gate processor (suspended delivery) | `lang-app/src/processors/gate.ts` |
| Join processor (collected delivery) | `lang-app/src/processors/join.ts` |
| Store processor (state management) | `lang-app/src/processors/store.ts` |
| How a language module wires together | `lang-app/src/grammar.ts` |
| Grammar YAML format (full example) | `lang-app/grammar.yaml` |
| Minimal language module | `lang-space/src/grammar.ts` |
| AI chat language module | `lang-ai/src/grammar.ts` |
| How grammars parse | `grammar/src/parsing/grammar-parser.ts` |
| Framework principles | `docs/spec/02-principles.md` |
| Architecture overview | `docs/spec/03-architecture.md` |
| Templates and examples | `docs/spec/06-templates.md` |
