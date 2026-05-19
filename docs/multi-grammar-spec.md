# Multi-Grammar Architecture — Specification
## Buildable spec for merged-graph multi-grammar runtime

---

## OVERVIEW

Multiple grammars merge into one engine with one graph. Each grammar stays independent — its own types, rules, processors, and YAML format. The runtime parses all grammars and blueprints, merges them into one combined grammar definition, and boots a single engine.

No bridges. No cross-engine communication. Cross-grammar connections are real edges in one graph.

---

## APP DECLARATION FORMAT

### `app.yaml`

```yaml
app:
  name: string
  description: string

grammars:
  - id: string              # unique ID used in cross-connections
    file: string            # path to grammar YAML

blueprints:
  - grammar: string         # references a grammar ID above
    file: string            # path to blueprint YAML

cross-connections:           # valid type-to-type connections between grammars
  - from: grammarId.type
    to: grammarId.type
```

### Example

```yaml
app:
  name: Messenger
  description: A chat application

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
  - from: cli.action
    to: app-flow.function
```

### Rules

- Every grammar must have a unique `id`.
- Every blueprint must reference exactly one grammar `id`.
- Multiple blueprints can reference the same grammar.
- `cross-connections` use `grammarId.type` format.
- Cross-connections are directional: `from → to` means only that direction is valid.
- No two grammars may define the same type name. The merge rejects type conflicts.

---

## RUNTIME SPECIFICATION

### `bootMulti(config: MultiBootConfig): Promise<AppInstance>`

```typescript
interface MultiBootConfig {
  appYaml: string;                          // raw app.yaml string
  grammarYamls: Record<string, string>;     // grammar ID → raw YAML string
  blueprintYamls: Record<string, string>;   // grammar ID → raw blueprint YAML string
  handlers?: Record<string, FunctionHandler>;
  effectHandlers?: Record<string, EffectHandler>;
  externals?: Record<string, ExternalHandler>;
}

interface AppInstance {
  engine: GraphEngine;                      // single merged engine
  grammar: CombinedGrammar;                 // combined dispatcher grammar
  dataLayers: Map<string, DataLayer>;       // grammar ID → data layer

  /** Inject into the merged engine */
  inject(pieceId: string, payload: any): Promise<void>;

  /** Read from a specific grammar's data layer */
  read(grammarId: string, storeId: string): any[];

  /** Listen to engine events */
  onEvent(listener: (event: RuntimeEvent) => void): () => void;

  /** Listen to grammar events from a specific grammar */
  onGrammarEvent(grammarId: string, listener: (event: GrammarEvent) => void): () => void;
}
```

### Boot Sequence

```
1.  Parse app.yaml
    → list of grammar IDs, grammar files, blueprint files
    → cross-connections list

2.  For each grammar:
    a. Parse grammar YAML → GrammarData (types, rules, effect phases)
    b. Parse blueprint YAML → ParsedBlueprint (pieces, flows, effects, engine data)

3.  Check for type conflicts
    → reject if two grammars define the same type name

4.  Build type ownership map
    → type name → grammar ID (e.g., "action" → "cli", "input" → "app-flow")

5.  Merge connection rules
    → all internal validConnections from each grammar
    → all cross-connections from app.yaml (parsed into type pairs)

6.  Create combined GrammarDefinition
    → dispatcher that routes processNode/validateEdge by type ownership

7.  Merge all blueprints into one
    → combined nodes + combined edges + combined pieces + combined flows + combined effects

8.  Create one GraphEngine
    → register combined grammar
    → load merged blueprint

9.  Initialize data layers per grammar
    → each grammar's data pieces create stores in their own data layer

10. Return AppInstance
```

---

## COMBINED GRAMMAR

The combined grammar implements `GrammarDefinition`. It does not have its own logic. It dispatches to the owning grammar.

### Type Ownership

```typescript
// Built during merge from all grammar GrammarData
typeOwnership: Map<string, string>  // type name → grammar ID
```

### processNode

```typescript
async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
  const grammarId = this.typeOwnership.get(node.type);
  const grammar = this.grammars.get(grammarId);
  return grammar.processNode(node, payload);
}
```

### validateEdge

```typescript
validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult {
  const fromNode = nodes.find(n => n.id === edge.from);
  const toNode = nodes.find(n => n.id === edge.to);

  const fromGrammarId = this.typeOwnership.get(fromNode.type);
  const toGrammarId = this.typeOwnership.get(toNode.type);

  // Same grammar → owning grammar validates
  if (fromGrammarId === toGrammarId) {
    return this.grammars.get(fromGrammarId).validateEdge(edge, nodes);
  }

  // Cross-grammar → check cross-connections
  const fromType = `${fromGrammarId}.${fromNode.type}`;
  const toType = `${toGrammarId}.${toNode.type}`;
  const allowed = this.crossConnections.some(
    cc => cc.from === fromType && cc.to === toType
  );

  if (!allowed) {
    return {
      valid: false,
      errors: [{ message: `Cross-grammar connection not allowed: ${fromType} → ${toType}` }]
    };
  }

  return { valid: true, errors: [] };
}
```

### validateGraph

Each sub-grammar receives only the edges where at least one endpoint belongs to it. Cross-grammar edges are validated by `validateEdge`, not by sub-grammar `validateGraph`. This prevents false orphan warnings and prevents validators from encountering pieces outside their knowledge.

```typescript
validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult {
  const errors: ValidationError[] = [];

  // Run each grammar's validator on its own nodes + filtered edges
  for (const [grammarId, grammar] of this.grammars) {
    const grammarNodes = nodes.filter(n => this.typeOwnership.get(n.type) === grammarId);
    const grammarNodeIds = new Set(grammarNodes.map(n => n.id));

    // Only edges where at least one endpoint belongs to this grammar
    const grammarEdges = edges.filter(
      e => grammarNodeIds.has(e.from) || grammarNodeIds.has(e.to)
    );

    const result = grammar.validateGraph(grammarNodes, grammarEdges);
    errors.push(...result.errors);
  }

  return { valid: errors.length === 0, errors };
}
```

---

## CROSS-CONNECTION VALIDATION

Three validation layers:

| Layer | What | Who |
|-------|------|-----|
| **Internal** | Edges within one grammar | That grammar's own rules |
| **Cross** | Edges between grammars | app.yaml `cross-connections` |
| **Graph** | Overall integrity | Combined: each grammar validates its own nodes |

An edge from `send` (CLI `action`) to `msg-input` (app-flow `input`):

1. Is it cross-grammar? Yes — `action` is CLI, `input` is app-flow.
2. Does `cli.action → app-flow.input` exist in cross-connections? Yes.
3. Valid.

An edge from `send` (CLI `action`) to `messages` (app-flow `data`):

1. Is it cross-grammar? Yes.
2. Does `cli.action → app-flow.data` exist in cross-connections? No.
3. Rejected.

---

## SCOPE SEMANTICS IN MERGED GRAPH

Each grammar assigns its own meaning to `edge.scope`:

- **App-flow:** flow name (for execution scoping). The function processor filters outgoing edges by `executionFlow` — only edges with matching scope fire.
- **CLI:** `'cli'` (grammar tag, for identification).

This works today because:
- Cross-grammar edges go CLI → app-flow direction (`action → input`)
- The scope filter only runs on outgoing edges from app-flow function nodes
- Function nodes only have app-flow outgoing edges
- CLI edges never arrive at a function node's outgoing filter

**Current constraint: cross-grammar edges only support CLI → app-flow direction.** Reverse direction (app-flow function → CLI menu) is not supported. If needed later, the function processor's scope filter must be updated to allow cross-grammar edges regardless of scope.

---

## DATA LAYER MERGE

Each grammar owns its own data layer. Data stores from the app-flow grammar are separate from data stores in other grammars. The merged runtime holds all data layers, keyed by grammar ID.

When a CLI action node processes, it can read from the app-flow's data layer through the combined context — but only for display purposes. The CLI grammar's processor receives the data it needs through the edge payload, not by directly accessing the app-flow's data layer.

---

## INPUT STAGING

When multiple inputs feed one function, the grammar stages and merges them.

### Staging Behavior by Kind

| Kind | Behavior | Delivery |
|------|----------|----------|
| `text` | Stage value in flow staging area | No downstream delivery |
| `select` | Stage value in flow staging area | No downstream delivery |
| `toggle` | Stage value in flow staging area | No downstream delivery |
| `file` | Stage value in flow staging area | No downstream delivery |
| `tap` | Merge all staged values, deliver to downstream | Immediate delivery |
| `submit` | Merge all staged values, deliver to downstream | Immediate delivery |
| `swipe` | Merge all staged values, deliver to downstream | Immediate delivery |

### Staging Rules

1. **Per-flow staging.** Each flow has its own staging area.
2. **Last value wins.** Same input fires twice before trigger → second replaces first.
3. **Staging clears after trigger.** Merged payload delivered → staging area cleared.
4. **Input processor owns staging.** Not the engine. Not the runtime. The grammar.

### Impact on Engine

None. The engine calls `processNode()` and receives `ProcessResult`. If the input stages without delivering, it returns `{ result: payload, targets: [] }`. Same interface. Same loop.

---

## BACKWARD COMPATIBILITY

### Single-Grammar Apps

The existing `boot()` function stays unchanged:

```typescript
const app = await boot({
  blueprintYaml,
  grammarYaml,
  handlers,
  effectHandlers,
  externals,
});
```

The multi-grammar boot is a separate function:

```typescript
const app = await bootMulti({
  appYaml,
  grammarYamls,
  blueprintYamls,
  handlers,
  effectHandlers,
  externals,
});
```

Both coexist. No breaking changes.

### Messenger App

Continues to work as-is. Single grammar. Single engine. All existing tests stay green.

---

## LAYER IMPACT

| Component | Change |
|-----------|--------|
| `@ara/engine` | **None.** Same code. One instance. |
| `@ara/grammar` | **Minor.** Input staging in input processor. |
| `@ara/app` | **Growth.** New `bootMulti()` function. Merge logic. Combined grammar dispatcher. |
| CLI grammar | **New package.** `@ara/cli` — types, parser, processors for terminal interaction. |
| Screen grammar | **Future package.** Same pattern as CLI. |
| Existing apps | **None.** Backward compatible. |

---

## FILE STRUCTURE (Messenger with CLI)

```
messenger/
  app.yaml                  ← declares grammars + blueprints + cross-connections
  app-flows.yaml            ← app-flow blueprint (existing format)
  cli.yaml                  ← CLI blueprint (new grammar format)
  handlers/
    send-message.ts
    validate.ts
    add-timestamp.ts
    save-msg.ts
  effects/
    not-empty.ts
  package.json              ← depends on @ara/app
```

Grammar YAML files:

```
grammar/
  grammar.yaml              ← app-flow grammar (existing)
  cli-grammar.yaml          ← CLI grammar (new)
```

---

## WHAT'S NEXT

1. **CLI grammar implementation** — `@ara/cli` package with types, parser, processors
2. **Merge logic in @ara/app** — `bootMulti()` function, combined grammar dispatcher
3. **Input staging** — grammar-level input merging
4. **Messenger CLI demo** — prove multi-grammar merge works with a real app
5. **Screen grammar** — same pattern as CLI, for visual interfaces

Each step is buildable independently. Each step is testable independently. No big bang.
