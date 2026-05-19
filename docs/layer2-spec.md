# Layer 2 Specification (v2)
## Data-Driven Grammar — Buildable Specification

---

## PURPOSE

Layer 2 is a grammar driven by `grammar.yaml` + TypeScript processors. It plugs into Layer 1's Grammar Slot using the same `GrammarDefinition` interface. The engine is unchanged.

---

## ARCHITECTURE

```
grammar/
  grammar.yaml              ← types, connection rules, properties, effects
  src/
    grammar.ts              ← AppGrammar — reads parsed grammar data, implements GrammarDefinition
    processors/
      input.ts              ← processes input nodes
      function.ts           ← processes function nodes
      output.ts             ← processes output nodes
      data.ts               ← processes data nodes
      external.ts           ← processes external nodes
    effects.ts              ← pre/post/wrap effect execution
    params.ts               ← {{data}} reference resolution
    data-layer.ts           ← reactive stores + write intents
    handler-registry.ts     ← maps handler names to implementations
    types.ts                ← grammar-specific types
```

Depends on: `@ara/engine`, `@ara/parser`

---

## GRAMMAR.YAML FORMAT

```yaml
grammar:
  name: ara-app

  types:
    - name: input
      description: Entry point for user actions. Triggers flows when fired.
      connectsTo: [function]
      properties:
        - name: kind
          description: Input variant
          values: [tap, text, toggle, submit, swipe, select, file, voice]
        - name: field
          description: The payload key this input provides
        - name: goesTo
          description: Screen ID for pure navigation. __back__ for back.
      processor: input

    - name: function
      description: Transforms payloads. The workhorse.
      connectsTo: [function, output, data, external]
      properties:
        - name: handler
          description: Browser-safe handler file name
        - name: server
          description: Server-only handler file name
        - name: contains
          description: IDs of inner functions to execute sequentially
          type: composition
        - name: params
          description: Parameters injected into payload
          type: map
        - name: logic
          description: Plain English branching description
      processor: function

    - name: output
      description: Renders data through components.
      connectsTo: []
      properties:
        - name: format
          description: Generic component format
          values: [list, grid, single, chart, badge, notification]
        - name: component
          description: Custom component name
        - name: source
          description: Data piece ID to auto-display
        - name: display
          description: Space-separated field names to render
      processor: output

    - name: data
      description: Reactive store. Holds state.
      connectsTo: [function]
      properties:
        - name: structure
          description: Expected data shape (informational)
        - name: persist
          description: Persistence mode
          values: [local]
      processor: data

    - name: external
      description: Gateway to outside systems.
      connectsTo: [function]
      properties:
        - name: handler
          description: External handler name
        - name: protocol
          description: Communication protocol (informational)
        - name: endpoint
          description: Service endpoint (informational)
        - name: config
          description: Configuration with {{data}} references
          type: map
      processor: external

  effects:
    - name: auth
      phase: pre
      description: Authorization check
    - name: validation
      phase: pre
      description: Input validation
    - name: loading
      phase: wrap
      description: Loading state during execution
    - name: caching
      phase: wrap
      description: Caches results with TTL
    - name: error
      phase: post
      description: Error handling
    - name: logging
      phase: post
      description: Execution logging
```

---

## HOW GRAMMAR.YAML FEEDS THE SYSTEM

### Connection Rules

Derived from each type's `connectsTo` field:

```typescript
// parser reads grammar.yaml and produces:
const validConnections = types.flatMap(t =>
  t.connectsTo.map(target => [t.name, target])
);
// → [['input','function'], ['function','function'], ['function','output'], ...]
```

This becomes the `validateEdge` function in the GrammarDefinition.

### Type Lookup

The grammar stores type definitions from grammar.yaml. When validating or processing, it looks up a node's type and checks its properties against the grammar's declarations.

### Processor Dispatch

Each type declares a `processor` field. The grammar uses this to dispatch to the right processor at runtime:

```typescript
async processNode(node, payload) {
  const typeDef = this.types.get(node.type);
  const processor = this.processors[typeDef.processor];
  return processor(node, payload, ctx);
}
```

---

## PROCESSORS

Same as v1. Each processor receives an EngineNode, a payload, and a ProcessorContext. Returns ProcessResult.

The key difference: processors now read type-specific properties from `node.properties` (set by the parser) instead of hardcoded fields. The grammar.yaml declares what properties exist. The processors read them.

### Input Processor

Reads from node.properties: `kind`, `field`, `goesTo`, `params`

### Function Processor

Reads from node.properties: `handler`, `contains`, `params`, `logic`

### Output Processor

Reads from node.properties: `format`, `component`, `source`, `display`

### Data Processor

Reads from node.properties: `structure`, `persist`

### External Processor

Reads from node.properties: `handler`, `protocol`, `endpoint`, `config`

---

## EFFECTS, PARAMS, DATA LAYER, HANDLER REGISTRY

Unchanged from v1. Same specifications. Same behavior. These are code — they don't change when the grammar becomes YAML-driven.

---

## GRAMMAR REGISTRATION

The AppGrammar class still implements GrammarDefinition. The only change is that types, rules, and property definitions come from parsed grammar.yaml data instead of hardcoded constants.

```typescript
class AppGrammar implements GrammarDefinition {
  // Populated from grammar.yaml via parser
  types: Map<string, TypeDefinition>;
  validConnections: [string, string][];
  effectPhases: Map<string, string>;

  // Pluggable processors
  processors: Map<string, Processor>;

  // Same sub-systems as v1
  dataLayer: DataLayer;
  handlerRegistry: HandlerRegistry;
  effectRunner: EffectRunner;

  validateEdge(edge, nodes) {
    const fromType = this.getPieceType(edge.from);
    const toType = this.getPieceType(edge.to);
    return this.validConnections.some(([f,t]) => f === fromType && t === toType);
  }

  async processNode(node, payload) {
    const typeDef = this.types.get(node.type);
    const processor = this.processors.get(typeDef.processor);
    return processor(node, payload, this.buildContext());
  }
}
```

---

## LAYER 1 CHANGES

**None.** The GrammarDefinition interface is unchanged. The engine is unchanged. The grammar.yaml is parsed by the parser module and fed into the grammar as constructor arguments. The engine never sees YAML.

---

## MIGRATION FROM V1

| V1 (TypeScript) | V2 (YAML + Code) |
|-----------------|-------------------|
| `validators.ts` hardcoded rules | `grammar.yaml` declares rules |
| `kernel-schema.ts` type definitions | `grammar.yaml` type definitions |
| Processors read typed fields | Processors read node.properties |
| Grammar class has hardcoded types | Grammar class receives parsed data |
| Change rule → edit code, rebuild | Change rule → edit YAML |
| New grammar → new TypeScript class | New grammar → new YAML file |
