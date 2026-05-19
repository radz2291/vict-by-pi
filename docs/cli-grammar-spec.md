# CLI Grammar — Specification
## Buildable spec for a basic terminal interaction grammar

---

## OVERVIEW

A grammar with two types (`menu`, `action`) that makes any Ara app runnable in the terminal. Merges with app-flow through the standard multi-grammar merge. One engine. One graph.

---

## GRAMMAR TYPES

### menu

Displays numbered choices. Waits for selection. Dispatches to the chosen target.

| Property | Type | Description |
|----------|------|-------------|
| `items` | array | List of choices |
| `items[].label` | string | Display text |
| `items[].goes-to` | string | Target piece ID |

**Connects to:** `action` (within CLI), or any cross-grammar type allowed by cross-connections.

**Processor behavior:**
1. Print numbered items
2. Read user input
3. Match to item by index
4. Return targets for the matching edge only (filtered by `on`)

### action

Prompts user for values. Delivers collected payload through outgoing edges.

| Property | Type | Description |
|----------|------|-------------|
| `prompts` | array | Questions to ask |
| `prompts[].ask` | string | Question text |
| `prompts[].field` | string | Payload key for the answer |
| `prompts[].choices` | string[] | Optional. Restricts input to these values |

**Connects to:** Any cross-grammar type allowed by cross-connections (typically `input`).

**Processor behavior:**
1. For each prompt: print question, read input
2. Collect into `{ [field]: answer }`
3. Return all outgoing edges as targets with collected payload

**No prompts = trigger.** Fires immediately with empty payload.

---

## CLI BLUEPRINT FORMAT

```yaml
cli:
  title: string
  description: string        # optional

  pool:
    - id: string
      type: menu | action
      does: string
      ...type-specific properties

  connections:
    - from: string
      to: string             # can reference app-flow pieces
      carries: string
      on?: string            # branch filter for menu dispatch

  shows:
    actionId: storeId        # after action completes, display this data store
```

---

## PARSER

The CLI grammar owns its own parser.

### `parseCliBlueprint(yamlString: string): ParsedCliBlueprint`

```typescript
interface ParsedCliBlueprint {
  cli: {
    title: string;
    description: string;
  };

  engine: {
    nodes: NodeDefinition[];
    edges: EdgeDefinition[];
  };

  pieces: CliPiece[];
  connections: CliConnection[];
  shows: Record<string, string>;
}

interface CliPiece {
  id: string;
  type: 'menu' | 'action';
  does: string;
  properties: Record<string, any>;
}

interface CliConnection {
  from: string;
  to: string;
  carries: string;
  on?: string;
}
```

### YAML to Engine Mapping

**Pieces → Nodes:**

```typescript
function cliPieceToNode(piece: CliPiece): NodeDefinition {
  return {
    id: piece.id,
    type: piece.type,
    properties: piece.properties,
  };
}
```

**Connections → Edges:**

```typescript
function cliConnectionToEdge(conn: CliConnection, index: number): EdgeDefinition {
  return {
    id: `cli:${conn.from}->${conn.to}:${index}`,
    from: conn.from,
    to: conn.to,
    properties: {
      carries: conn.carries,
      ...(conn.on ? { on: conn.on } : {}),
    },
    scope: 'cli',
  };
}
```

---

## PROCESSORS

### Menu Processor

```typescript
async function processMenu(
  node: EngineNode,
  payload: any,
  ctx: CliProcessorContext
): Promise<ProcessResult> {
  const piece = ctx.pieces.get(node.id);
  const items = piece?.properties?.items ?? [];

  // Display
  ctx.io.write(`\n${piece.does}\n`);
  items.forEach((item, i) => ctx.io.write(`  ${i + 1}. ${item.label}\n`));
  ctx.io.write('\n> ');

  // Read
  const input = await ctx.io.read();
  const index = parseInt(input) - 1;
  const selected = items[index];

  if (!selected) {
    ctx.io.write('Invalid selection.\n');
    return { result: payload, targets: [] };
  }

  // Only fire the edge matching this selection
  const outgoing = ctx.getOutgoing(node.id);
  const targets = outgoing
    .filter(edge => edge.properties?.on === input || edge.properties?.on === selected.goesTo)
    .map(edge => ({ edgeId: edge.id, payload: { selection: input, goesTo: selected.goesTo } }));

  return { result: { selection: input }, targets };
}
```

### Action Processor

```typescript
async function processAction(
  node: EngineNode,
  payload: any,
  ctx: CliProcessorContext
): Promise<ProcessResult> {
  const piece = ctx.pieces.get(node.id);
  const prompts = piece?.properties?.prompts ?? [];

  const collected: Record<string, any> = {};

  for (const prompt of prompts) {
    ctx.io.write(`${prompt.ask}: `);
    const input = await ctx.io.read();

    if (prompt.choices && !prompt.choices.includes(input)) {
      ctx.io.write(`Invalid. Options: ${prompt.choices.join(', ')}\n`);
      ctx.io.write(`${prompt.ask}: `);
      collected[prompt.field] = await ctx.io.read();
    } else {
      collected[prompt.field] = input;
    }
  }

  const outgoing = ctx.getOutgoing(node.id);
  const targets = outgoing.map(edge => ({
    edgeId: edge.id,
    payload: collected,
  }));

  return { result: collected, targets };
}
```

---

## I/O ADAPTER

The grammar is I/O-agnostic. It uses an adapter, not stdin directly.

```typescript
interface CliIO {
  write(text: string): void;
  read(): Promise<string>;
}
```

**Terminal adapter:** reads stdin, writes stdout.
**Agent adapter:** receives JSON, returns JSON.

Same grammar. Same processors. The grammar doesn't know who's driving.

---

## PROCESSOR CONTEXT

```typescript
interface CliProcessorContext {
  pieces: Map<string, CliPiece>;
  io: CliIO;
  getOutgoing: (nodeId: string) => EngineEdge[];
  shows: Record<string, string>;
  dataLayers: Map<string, DataLayer>;
}
```

---

## DISPLAY AFTER ACTION

The `shows` config maps actions to data stores. After an action completes and the app-flow processes, the CLI runtime reads the specified data store and prints it.

This is handled by the CLI main loop, not by the action processor.

---

## SCOPE

CLI edges use `scope: 'cli'`. This is a grammar tag for identification. It does not interact with app-flow's flow-scoped execution filtering because cross-grammar edges only go CLI → app-flow direction. See multi-grammar spec "SCOPE SEMANTICS IN MERGED GRAPH" for details.

---

## PACKAGE STRUCTURE

```
cli/
  package.json              ← @ara/cli, depends on @ara/engine
  tsconfig.json
  vitest.config.ts
  src/
    index.ts
    types.ts
    parser.ts
    cli-grammar.ts
    processors/
      menu.ts
      action.ts
  tests/
    parser.test.ts
    menu.test.ts
    action.test.ts
    cli-grammar.test.ts
```

---

## APP.YAML FOR MESSENGER

```yaml
app:
  name: Messenger

grammars:
  - id: app-flow
    file: grammar.yaml
  - id: cli
    file: cli-grammar.yaml

blueprints:
  - grammar: app-flow
    file: app-flows.yaml
  - grammar: cli
    file: cli.yaml

cross-connections:
  - from: cli.action
    to: app-flow.input
```

---

## LAYER IMPACT

| Component | Change |
|-----------|--------|
| `@ara/engine` | **None.** |
| `@ara/grammar` | **None.** |
| `@ara/app` | **Growth.** `bootMulti()` + merge + combined grammar dispatcher. |
| `@ara/cli` | **New.** Types, parser, processors, I/O adapter. |
| Existing apps | **None.** |

---

## WHAT'S NEXT

1. **Implement `@ara/cli`** — types, parser, processors, I/O adapter
2. **Implement `bootMulti()` in `@ara/app`** — merge logic, combined grammar dispatcher
3. **Messenger CLI demo** — boot messenger with CLI, interact in terminal
