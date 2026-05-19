# Layer 1 Impact Assessment
## Changes Required for YAML-Driven Architecture

---

## VERDICT: NO CHANGES REQUIRED

Layer 1 is clean. The engine does exactly what it should: store nodes, store edges, run graphs. The YAML-driven architecture changes everything ABOVE Layer 1. Nothing below it.

---

## WHY NO CHANGES

The engine already provides everything the new architecture needs:

| Need | Engine Already Has |
|------|-------------------|
| Store arbitrary node types | `type` field is a string — grammar defines meaning |
| Store arbitrary node properties | `properties` map — any key/value pairs |
| Store arbitrary edge properties | `properties` map on edges |
| Scope edges to flows | `scope` field on edges |
| Register a grammar | `GrammarSlot.register()` |
| Validate edges via grammar | Grammar's `validateEdge()` callback |
| Validate full graph | Grammar's `validateGraph()` callback |
| Process nodes via grammar | Grammar's `processNode()` callback |
| Handle errors via grammar | Grammar's `processError()` callback |

The engine never needs to know:
- What "input" means
- What "function" means
- What connections are valid
- What properties a node should have
- Whether the grammar came from YAML, JSON, or a visual editor

All of that flows through the GrammarDefinition interface. The interface doesn't change. The engine doesn't change.

---

## WHAT WAS CONSIDERED

### "Should the engine read YAML directly?"

No. YAML parsing is a dependency. The engine is zero-dependency. Adding a YAML parser would break the dumb test — the engine would have opinions about file formats.

The parser module handles YAML. The engine handles graphs. Clean separation.

### "Should the engine understand grammar.yaml format?"

No. The engine understands `GrammarDefinition` — a TypeScript interface. The parser converts grammar.yaml into a `GrammarDefinition`. The engine doesn't know the data came from YAML.

### "Should the engine store type definitions?"

No. Type definitions (what properties each type has, what values are allowed) are grammar-specific. The engine stores them in node.properties as opaque data. The grammar reads and interprets them.

---

## CONFIDENCE

High. The engine was designed to be dumb. It stayed dumb through the entire Layer 2 build. The YAML refactor changes how grammar data is produced (parser reads YAML instead of TypeScript constants) but not how it's consumed (GrammarDefinition interface).

The engine's 73 tests remain the gold standard. If they pass, the engine is correct.
