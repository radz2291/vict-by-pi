# Parser — Concept
## The Translator Between YAML and the Engine

---

## WHAT THIS IS

Layer 1 is the engine. It speaks TypeScript data objects — `BlueprintDefinition` with nodes and edges as arrays. It doesn't know what YAML is. It doesn't want to know.

Layer 2 is a grammar written in YAML. Layer 3 is an app blueprint written in YAML. Both are YAML. The engine doesn't read YAML.

The parser is the **translator.** It sits between the YAML files and the engine. It reads YAML, converts it to the data objects the engine expects, and hands them over.

```
grammar.yaml     →  Parser  →  GrammarDefinition    →  Engine
blueprint.yaml   →  Parser  →  BlueprintDefinition  →  Engine
```

Same parser. Two different inputs. Same engine. Two different purposes.

---

## WHY IT'S SEPARATE

Three reasons:

**1. Layer 1 stays pure.** Zero dependencies. The engine never imports a YAML library. It only receives data objects. This means the engine can run anywhere — browser, server, edge, test — without pulling in file-reading or parsing libraries.

**2. YAML is not the only format.** Right now you write blueprints in YAML. But someone else might want JSON. Or TOML. Or a visual editor that outputs data objects directly. The parser is swappable. The engine doesn't care what format the data came from.

**3. Parsing is intelligence.** Reading a file, understanding its structure, converting it to a different shape — that's interpretation. The engine is dumb. The parser is not dumb. They have different jobs. Keep them separate.

---

## THE FRACTAL PATTERN

Both grammar.yaml and blueprint.yaml are **graphs.** Nodes and edges. The same structure at two different levels.

The parser treats them the same way:
- Read YAML
- Find the nodes
- Find the edges
- Convert to engine data objects

For grammar.yaml:
- Nodes = type definitions (input, function, output, data, external)
- Edges = connection rules (input → function, function → output, etc.)

For blueprint.yaml:
- Nodes = pieces (msg-input, send-message, chat-output, etc.)
- Edges = connections (msg-input → send-message, send-message → chat-output, etc.)

Same shape. Same parser. Different meaning. The engine runs both.

---

## WHAT THE PARSER DOES

**Reads** — takes a YAML string or file path
**Converts** — transforms YAML structure into engine data objects
**Validates structure** — checks that required fields exist, types are correct, IDs are unique
**Does NOT validate meaning** — it doesn't check if "input → output" is valid. That's the grammar's job.

The parser is like a film loader. It takes the film canister, loads it into the magazine, threads it through the gate. It doesn't decide what the movie is about. It just makes sure the film is loaded correctly so the camera can run.

---

## WHAT THE PARSER DOES NOT DO

- Does not validate connection rules (grammar's job)
- Does not validate graph logic (grammar's job)
- Does not execute anything (engine's job)
- Does not know what "input" or "function" means (grammar's job)
- Does not depend on Layer 2 or Layer 3

The parser is format-specific but domain-agnostic. It reads YAML and produces data. Period.
