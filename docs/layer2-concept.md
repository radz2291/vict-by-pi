# Layer 2 — The Grammar (v2)
## Data-Driven Grammar, Powered by YAML

---

## WHAT CHANGED

The old Layer 2 was TypeScript code. Types, rules, and behavior — all hardcoded.

The new Layer 2 is **YAML + processors.** The structure and rules live in `grammar.yaml`. The behavior lives in small processor files — one per type. Clean separation between what you declare (YAML) and what you execute (code).

---

## THE FRACTAL

Every layer in this system is a graph:

```
grammar.yaml     →  nodes = types,  edges = connection rules
blueprint.yaml   →  nodes = pieces, edges = connections
```

Same shape. Same parser reads both. Same engine runs both. The only difference is what the graph *means.*

The grammar is a **meta-graph.** It describes what kind of graphs are allowed below it. The blueprint is an **app-graph.** It describes a specific app within those rules.

The engine doesn't distinguish between them. It's nodes and edges all the way down.

---

## THE TWO PIECES OF LAYER 2

### 1. grammar.yaml — The Rules

Pure data. Declares:
- **Types** — what kinds of nodes exist (input, function, output, data, external)
- **Connection rules** — which types can connect to which (input → function, etc.)
- **Properties** — what fields each type supports
- **Effects** — what modifier types are available and when they run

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
      processor: input

    - name: function
      description: Transforms payloads
      connectsTo: [function, output, data, external]
      properties:
        - name: handler
        - name: contains
          type: composition
        - name: params
      processor: function

    # ... etc
```

**Adding a new type** = add a block to grammar.yaml. No code changes.
**Changing a connection rule** = edit one line in grammar.yaml. No code changes.
**Building a different grammar** = different YAML file. Same engine. Same processors.

### 2. Processors — The Behavior

One file per type. Pure code. Receives data, processes it, returns result.

```typescript
// processors/input.ts
export async function processInput(node, payload, ctx) {
  // resolve params, handle navigation, fire connections
  return { result, targets };
}
```

Processors are **pluggable.** The grammar.yaml declares which processor each type uses. You can swap processors without changing the grammar. You can have different processors for different grammars.

---

## HOW IT PLUGS TOGETHER

```
grammar.yaml       →  Parser  →  ParsedGrammar  →  Grammar loads types & rules
                                              →  Grammar registers processors

blueprint.yaml     →  Parser  →  ParsedBlueprint →  Engine loads graph
                                              →  Grammar validates graph
                                              →  Grammar processes nodes at runtime
```

1. Parser reads grammar.yaml → grammar knows its types and rules
2. Grammar registers into Layer 1's Grammar Slot (same interface as before)
3. Parser reads blueprint.yaml → engine loads the graph → grammar validates
4. At runtime, engine calls grammar.processNode() → grammar dispatches to the right processor

---

## WHY THIS IS BETTER

**The old way:** Change a connection rule → find the TypeScript file → find the validation function → edit code → rebuild → test.

**The new way:** Change a connection rule → edit YAML → done.

**The old way:** Build a new grammar → write a new GrammarDefinition class → wire it all up → test.

**The new way:** Write a new grammar.yaml. Same processors. Same engine.

The grammar is data now. Data is easier to change than code. Data is easier to validate than code. Data is easier to generate than code. If you build a visual editor one day, it outputs YAML. If an AI agent wants to create a new grammar, it writes YAML.

---

## WHAT'S CODE AND WHAT'S DATA

| What | Where | Format |
|------|-------|--------|
| Types (input, function, etc.) | grammar.yaml | Data |
| Connection rules | grammar.yaml | Data |
| Type properties | grammar.yaml | Data |
| Effect types | grammar.yaml | Data |
| Input processing | processors/input.ts | Code |
| Function processing | processors/function.ts | Code |
| Data processing | processors/data.ts | Code |
| Output processing | processors/output.ts | Code |
| External processing | processors/external.ts | Code |
| Effect execution | effects.ts | Code |
| Param resolution | params.ts | Code |

**Rule of thumb:** If it's a rule or a structure, it's YAML. If it's behavior, it's code.

---

## LAYER 1 IMPACT

**None.** Layer 1 is unchanged. The grammar still registers through the same GrammarDefinition interface. The engine still runs the same delivery loop. The grammar.yaml is parsed externally and fed into the grammar as data. The engine never sees YAML.

---

## THE RELATIONSHIP

```
Layer 1 (Engine):     "I run graphs. Tell me the rules."
Parser:               "I read YAML. I give the engine data."
Layer 2 (Grammar):    "grammar.yaml is my rules. processors/ is my brain."
Layer 3 (App):        "blueprint.yaml is my app. handlers/ is my work."
```
