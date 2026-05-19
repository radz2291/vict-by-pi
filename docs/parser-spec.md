# Parser Specification
## Buildable Specification for the YAML Parser

---

## PURPOSE

The parser reads YAML strings and converts them into engine data objects. It handles two YAML formats: grammar definitions and blueprint definitions. It produces the TypeScript shapes that Layer 1 expects.

---

## DEPENDENCY

- `js-yaml` — YAML parsing library. The only dependency.
- `@ara/engine` — for type definitions (`BlueprintDefinition`, `NodeDefinition`, `EdgeDefinition`, etc.)

---

## API

### `parseGrammar(yamlString: string): ParsedGrammar`

Reads a grammar YAML file and produces grammar registration data.

**Input — grammar.yaml format:**

```yaml
grammar:
  name: ara-app

  types:
    - name: input
      description: Entry point for user actions
      connectsTo: [function]
      properties:
        - name: kind
          values: [tap, text, toggle, submit, swipe, select]
        - name: field
        - name: goesTo

    - name: function
      description: Transforms payloads
      connectsTo: [function, output, data, external]
      properties:
        - name: handler
        - name: contains
          type: composition
        - name: params

    # ... remaining types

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

**Output — ParsedGrammar:**

```typescript
interface ParsedGrammar {
  id: string;
  types: TypeDefinition[];
  effectTypes: EffectTypeDefinition[];
  validConnections: [string, string][];
}

interface TypeDefinition {
  name: string;
  description: string;
  connectsTo: string[];
  properties: PropertyDefinition[];
}

interface PropertyDefinition {
  name: string;
  values?: string[];       // allowed values (enum)
  type?: string;           // special types: composition, map
}

interface EffectTypeDefinition {
  name: string;
  phase: 'pre' | 'wrap' | 'post';
}
```

---

### `parseBlueprint(yamlString: string): ParsedBlueprint`

Reads a blueprint YAML file and produces engine loadable data + grammar-specific metadata.

**Input — blueprint.yaml format:**

```yaml
app:
  name: My Messenger
  description: A chat app

grammar: ara-app

fusion:
  pool:
    Auth:
      - id: email-input
        type: input
        does: User enters email
        kind: text
        field: email

    Chat:
      - id: msg-send-tap
        type: input
        does: User taps send
        kind: tap
      - id: send-message
        type: function
        does: Send a message
        handler: send-msg
        contains: [validate-msg, add-timestamp, save-msg]
      - id: validate-msg
        type: function
        does: Validate message is not empty
        handler: validate
      - id: add-timestamp
        type: function
        does: Add timestamp to message
        handler: timestamp
      - id: save-msg
        type: function
        does: Save message to store
        handler: save
      - id: chat-output
        type: output
        does: Display chat messages
        format: list
        source: conversation-data
      - id: conversation-data
        type: data
        does: Chat messages store
        structure: messages with sender, text, timestamp

    External:
      - id: supabase
        type: external
        does: Supabase backend
        protocol: websocket
        endpoint: Supabase messaging service

  flows:
    - name: Send Message
      does: Send a text message to a conversation
      connections:
        - from: msg-send-tap
          to: send-message
          carries: message text
        - from: send-message
          to: chat-output
          carries: formatted message

effects:
  - on: send-message
    type: validation
    handler: not-empty
    rule: Message must not be empty
```

**Output — ParsedBlueprint:**

```typescript
interface ParsedBlueprint {
  // Engine-loadable data
  engine: BlueprintDefinition;      // feeds directly into engine.load()

  // Grammar-specific metadata (engine doesn't use this)
  app: { name: string; description: string };
  grammarId: string;
  pieces: AppPiece[];                // full piece definitions with all properties
  flows: AppFlow[];                  // flow definitions with connections and config
  effects: AppEffect[];              // effect configurations
  modulePaths: string[];             // paths to module files (if declared)
}
```

The `engine` field contains the data Layer 1 needs. The rest is grammar-specific metadata that Layer 2 uses for processing.

---

### `parseModule(yamlString: string): ParsedModule`

Reads a module YAML file (partial blueprint). Same pool/flows structure as the root blueprint, but smaller.

**Output — ParsedModule:**

```typescript
interface ParsedModule {
  engine: {
    nodes: NodeDefinition[];
    edges: EdgeDefinition[];
  };
  pieces: AppPiece[];
  flows: AppFlow[];
}
```

---

### `mergeModules(root: ParsedBlueprint, modules: ParsedModule[]): ParsedBlueprint`

Merges module data into a root blueprint. Checks for duplicate node IDs.

---

## CONVERSION RULES

### YAML to Engine Nodes

| YAML field | Engine field |
|-----------|-------------|
| `id` | `id` |
| `type` | `type` |
| `contains` | `children` |
| all other fields | `properties` map |

Every YAML field that isn't `id`, `type`, or `contains` goes into the engine node's `properties` map. The engine doesn't interpret them. The grammar reads them from properties.

### YAML to Engine Edges

| YAML field | Engine field |
|-----------|-------------|
| `from` | `from` |
| `to` | `to` |
| `carries` | `properties.carries` |
| `on` | `properties.on` |
| (flow name) | `scope` |

Each connection in a flow gets the flow name as its `scope`.

Edge IDs are auto-generated: `{flowName}:{from}->{to}:{index}`

### YAML Bins

The pool can be:
- **Flat array**: `[{id, type, ...}, ...]`
- **Bin object**: `{ BinName: [{id, type, ...}], OtherBin: [...] }`

Both produce the same pieces. Bin grouping is metadata stored in the piece's `bin` property.

---

## STRUCTURAL VALIDATION

The parser validates structure, not meaning:

1. Every piece must have `id`, `type`, `does`
2. No duplicate piece IDs
3. Every connection `from` and `to` must reference existing piece IDs (unless modules present)
4. Every connection must have `carries`
5. Composition (`contains`) must reference pieces of the same type

Meaning validation (is this connection semantically legal?) is the grammar's job.

---

## LAYER 1 CHANGE REQUIRED

The engine's `BlueprintDefinition` currently has:

```typescript
interface BlueprintDefinition {
  grammar: string;
  nodes: NodeDefinition[];
  edges: EdgeDefinition[];
}
```

The `grammar` field is just a string identifier. This is fine. No change needed to the engine's data types.

However, the parser produces `ParsedBlueprint` which wraps `BlueprintDefinition` with grammar-specific metadata. The engine never sees the wrapper. Only the grammar sees it.

**No changes required to Layer 1 engine code.** The parser and grammar communicate through the existing interfaces.
