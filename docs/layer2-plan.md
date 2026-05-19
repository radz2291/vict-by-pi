# Layer 2 Build Plan (v2)
## Refactoring Grammar From Code to YAML + Processors

---

## CONTEXT

- Layer 1 engine: `../engine/` (built, 73 tests passing, unchanged)
- Parser: `../parser/` (to be built)
- Current Layer 2 code: `../grammar/` (built, 50 tests passing)
- grammar.yaml: to be created
- Reference: `../../05-ara-v6/src/lib/engine/kernel-schema.ts`

---

## STRATEGY

This is a **refactor, not a rewrite.** The current grammar code works. We're extracting hardcoded rules into YAML, keeping processors and sub-systems intact.

1. Create `grammar.yaml` from the existing hardcoded rules
2. Refactor `grammar.ts` to read parsed grammar data instead of hardcoded constants
3. Refactor `validators.ts` to derive rules from parsed grammar data
4. Refactor processors to read `node.properties` instead of typed fields
5. Keep data-layer, params, effects, handler-registry — unchanged
6. Keep all existing tests passing (adapted to new data flow)

---

## BUILD ORDER

### Step 1: grammar.yaml

Create the grammar YAML file from the existing `kernel-schema.ts` and `validators.ts`.

```yaml
grammar:
  name: ara-app
  types:
    - name: input
      description: Entry point for user actions
      connectsTo: [function]
      properties: [kind, field, goesTo, params]
      processor: input
    - name: function
      description: Transforms payloads
      connectsTo: [function, output, data, external]
      properties: [handler, server, contains, params, logic]
      processor: function
    - name: output
      description: Renders data
      connectsTo: []
      properties: [format, component, source, display]
      processor: output
    - name: data
      description: Reactive store
      connectsTo: [function]
      properties: [structure, persist]
      processor: data
    - name: external
      description: Gateway to outside
      connectsTo: [function]
      properties: [handler, protocol, endpoint, config]
      processor: external
  effects:
    - name: auth
      phase: pre
    - name: validation
      phase: pre
    - name: loading
      phase: wrap
    - name: caching
      phase: wrap
    - name: error
      phase: post
    - name: logging
      phase: post
```

**Test:** Parser can read it. Grammar receives the data. Types, connections, and properties match what was hardcoded before.

---

### Step 2: Refactor Grammar Class

Change `grammar.ts` to accept parsed grammar data as constructor input.

```typescript
// Before (v1):
class AppGrammar {
  types = ['input', 'function', 'data', 'output', 'external']; // hardcoded
}

// After (v2):
class AppGrammar {
  constructor(grammarData: ParsedGrammar, ...) {
    this.types = grammarData.types;           // from YAML
    this.validConnections = grammarData.validConnections; // from YAML
    this.effectTypes = grammarData.effectTypes;           // from YAML
  }
}
```

**Test:** Grammar registers with engine using data from grammar.yaml. Same integration tests pass.

---

### Step 3: Refactor Validators

`validators.ts` reads valid connections from the grammar data instead of the hardcoded `VALID_CONNECTIONS` array.

```typescript
// Before:
const VALID_CONNECTIONS = [['input','function'], ...]; // hardcoded

// After:
function isConnectionValid(from: string, to: string, grammar: ParsedGrammar): boolean {
  return grammar.validConnections.some(([f,t]) => f === from && t === to);
}
```

**Test:** Same connection validation tests pass, but now driven by grammar.yaml data.

---

### Step 4: Refactor Processors

Processors read `node.properties` instead of accessing typed fields directly.

```typescript
// Before (v1):
const piece = ctx.pieces.get(node.id);
if (piece.goesTo) { ... }

// After (v2):
const props = node.properties;
if (props.goesTo) { ... }
```

The grammar.yaml declares what properties exist. The processors read them from the generic properties map. No more typed piece objects — just engine nodes with properties.

**This is the biggest refactor.** Every processor needs to switch from `piece.field` to `node.properties.field`.

**Test:** Same integration tests pass. Processors work with node.properties.

---

### Step 5: Update Tests

Adapt existing tests to use grammar.yaml data instead of hardcoded values.

- Unit tests: mock parsed grammar data
- Integration tests: parse grammar.yaml, feed into grammar, run against engine

**Test:** All 50 existing tests pass (adapted).

---

### Step 6: Integration Test — The Dumb Test with YAML

Prove the fractal pattern works:

1. Parse `grammar.yaml` → load into grammar
2. Parse a `blueprint.yaml` → load into engine
3. Run the full flow
4. Swap `grammar.yaml` for a different grammar (water treatment)
5. Same engine. Same processors pattern. Different rules.

**Test:** Both grammars run on the same engine without engine changes.

---

## DELIVERABLES

- `grammar/grammar.yaml` — the five types, seven connections, all as data
- Refactored `grammar/src/` — reads parsed data, no hardcoded rules
- All tests passing
- Integration test proving YAML-driven grammar works with engine
- Parser dependency added to grammar package
