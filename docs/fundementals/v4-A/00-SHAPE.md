# Vict v2 — The Shape

## The One-Liner

Vict is a framework where **you declare your app as a graph of typed pieces connected by contracted wires, a language module gives those types meaning and enforces their promises, and a dumb engine walks the graph carrying signal from piece to piece — checking data shapes at every boundary.**

---

## The Diagram

```
                        grammar.yaml
                      (the specification)
                            │
                        parsed by
                            │
         ┌──── RUNTIME ────────────────────────────┐
         │  reads app.yaml, boots, merges, serves   │
         │                                           │
         │  ┌─ ENGINE ─────────────────────────┐    │
         │  │  stores graph, delivers signal,   │    │
         │  │  checks shapes, edits live        │    │
         │  │                                   │    │
         │  │  ┌─ LANG-* ───────────────────┐  │    │
         │  │  │  processes nodes,           │  │    │
         │  │  │  enforces contracts,        │  │    │
         │  │  │  manages state              │  │    │
         │  │  └────────────────────────────┘  │    │
         │  └───────────────────────────────────┘    │
         │                                           │
         │  HTTP: /grammar /graph /edit /test        │
         │        /execute /check /inspect /trace    │
         └───────────────────────────────────────────┘
```

**Three packages. One dependency direction.**

```
@vict/lang-*   →  @vict/engine
@vict/runtime  →  @vict/engine
```

Runtime depends on engine. Language modules depend on engine. Runtime and language modules never depend on each other directly — runtime discovers language modules through app.yaml.

---

## The Seven Primary Concepts

### 1. Piece
A typed node in the graph. Does one thing when signal arrives — receive input, transform data, store state, call an API, split, merge, or wait. Its type determines its behavior. Its contracts declare what it accepts and produces.

*Everything else is about pieces relating to other pieces.*

### 2. Wire
A directed edge between two pieces. Carries signal one way. Has a data contract — the typed shape that must flow through it. Can carry a condition (branch) or an error flag.

*Without wires, pieces are isolated boxes with no circulation.*

### 3. Flow
A named scope that groups wires. Only wires in the active flow fire when signal travels. One exception: stores feed transforms across flow boundaries, because state is global.

*Without flows, every injection fires every outgoing wire on every piece.*

### 4. Signal
The data traveling through the graph. Enters at a source, transforms as it moves through pieces, arrives at sinks and stores. Typed — every wire carries signal that matches its data contract.

*Without signal, the graph is static structure. Signal is what makes it alive.*

### 5. Handler
A named function that runs when signal arrives at a function piece. Receives signal + context, returns signal (possibly transformed). The only place where code exists. Referenced by name in the blueprint; resolved by the language module at runtime.

*Without handlers, transforms pass signal through unchanged — no behavior.*

### 6. Grammar
A YAML document shipped with each language module. Declares types, valid connections, data contracts, effect phases, and a guide section (procedures, pitfalls, rules). Self-describing — an AI reading grammar.yaml knows everything it needs to build a valid app.

*Without grammars, the engine has nodes with opaque types and no idea what to do.*

### 7. Blueprint
The declaration. Pure data (YAML). Lists pieces, wires, flows, and effects. References handlers by name. Contains no code. Validated against its grammar before loading. If invalid, rejected completely — no partial state. Editable live on a running graph.

*The blueprint is the shared artifact — AI generates it, human inspects it, engine runs it, visual tool renders it.*

---

## The Secondary Concepts

These are built from primaries. Learn them as needed.

| Concept | Built from | One sentence |
|---|---|---|
| **Contract** | Typed shape on pieces and wires | A named schema of typed fields that signal must satisfy at every boundary. |
| **Store** | Piece of type `store` | Holds state. Cross-flow readable. Written to by sinks, transforms, and behaviors. |
| **Branch** | Wire with condition | A conditional wire that only fires when the upstream piece signals the matching branch name. |
| **Error path** | Wire with `error: true` | Carries failure signal to a handler piece. If not wired, the flow stops. |
| **Behavior** | Property on function pieces | A declarative transform (map, call, write, route, pick, default, template) that replaces handler code for common patterns. |
| **Effect** | Handler + lifecycle position | A function that runs before, around, or after a piece processes signal. |
| **Fan / Join / Gate** | Piece types using delivery primitives | Parallel split, parallel merge, and suspended execution — visible in the graph, not buried in code. |

---

## The Hierarchy

```
BLUEPRINT — The app, declared as data.
├── PIECES — The nodes. Each has a type that determines behavior.
│   ├── Identity — id (unique) + does (plain-language description).
│   ├── Type — What kind. Determines processing behavior.
│   │   ├── source     — Entry point. Signal arrives from outside.
│   │   ├── transform  — Runs a handler or behavior. The workhorse.
│   │   │   ├── Handler reference — Name of the function to call.
│   │   │   ├── Behavior — Declarative transform (map, call, write, route, pick, default, template).
│   │   │   └── Subgraph — (optional) Inner transform pieces, same type, sequential.
│   │   ├── sink       — Exit point. Delivers signal out of the graph.
│   │   ├── store      — Holds state. Cross-scope readable. Written to by others.
│   │   ├── call       — External system. API, SDK, service.
│   │   ├── gate       — Suspends until external signal or timeout.
│   │   ├── fan        — Splits signal across an array field.
│   │   └── join       — Merges signals. Waits for all inputs.
│   ├── Input contract — What shape of signal this piece accepts.
│   └── Output contract — What shape of signal this piece produces.
│
├── WIRES — The directed edges. One-way. Carry signal.
│   ├── Direction — from → to. Never bidirectional.
│   ├── Data contract — The typed shape flowing through.
│   ├── Condition — (optional) Named branch. Only fires on match.
│   ├── Error — (optional) `error: true`. Carries failure signal.
│   └── Scope — Which flow owns this wire.
│
├── FLOWS — Named scopes. Group wires.
│   ├── Name — The flow's identity.
│   ├── Wires — Connections that fire when this flow is active.
│   └── Overrides — Per-piece param overrides specific to this flow.
│
├── CONTRACTS — Named data shapes. Reusable.
│   ├── Fields — Named, typed (string, number, boolean, array, object, ref).
│   └── Required/optional — Which fields must be present.
│
├── HANDLERS — Named functions referenced by transform pieces. Live outside the blueprint.
│   ├── Signature — async (payload, context) => result.
│   └── Return modifiers — branch, done, emit. Affect routing.
│
└── EFFECTS — Hooks around processing. Declared per-piece.
    ├── Phase — pre, wrap, or post.
    └── Handler reference — Name of the effect function.
```

---

## The Principles

1. **The engine delivers. The language module decides. The blueprint declares.** Three distinct responsibilities. No two merge without losing something.

2. **The engine provides the ruler. Language modules decide when to measure.** Shape checking is mechanical — does field A match field B? The engine owns this tool. Language modules call it during validation and processing.

3. **Dependencies always point downward.** Language modules depend on engine. Runtime depends on engine. Runtime discovers language modules. Language modules never import runtime or each other.

4. **One verb per behavior.** If you need two verbs, use two pieces. If you need composition, state, or branching logic inside a behavior, write a handler. Behaviors are the fast path for simple cases, not a replacement for the graph model.

5. **The graph shows both paths.** Success and failure. Happy path and error path. If something important happens that the graph can't show — loops, parallelism, waiting, failure — the graph has a gap, not a feature.

6. **Declaration is data. Behavior is code. They never mix.** No executable code in the blueprint. No hardcoded structure in handlers. Behaviors are data properties, not code.

7. **If a change requires modifying two packages, you're probably doing it wrong.** Each package has one job. A concern that spans packages probably belongs in exactly one of them.

8. **grammar.yaml is the specification.** Types, connections, contracts, procedures, pitfalls, rules. One file. Always fresh — it's what the system reads, not a derived artifact. If the grammar doesn't describe it, it doesn't exist for the AI.

9. **Invalid edits are rejected. Valid edits are atomic.** Either everything in an edit batch applies, or nothing does. The running graph is never left in a partial state.

10. **State survives edits.** Stores keep their data. Gates keep their pending signals. Joins keep their partial collections. Adding a piece to a running graph doesn't reset anything.

---

## The Rules

1. **The engine has zero dependencies.** It's the leaf of the dependency tree.
2. **The engine never interprets piece types.** It asks the language module and trusts the answer.
3. **Every wire has a data contract.** Shape mismatches are caught at validation, not at runtime.
4. **Loading is atomic.** A failed load clears everything. No partial graph.
5. **Language modules don't know about each other.** No cross-language imports. Cross-language connections declared in app.yaml.
6. **Handlers must satisfy their declared output contract.** Enforced at runtime. A handler returning the wrong shape is a handler bug.
7. **Signal flows forward.** Wires are directed. No back-edges. No cycles.
8. **Every piece has an implicit error output.** Wire it with `error: true` or the flow stops on failure.
9. **Orphan pieces are flagged.** Every piece must be reachable.
10. **Behaviors are pre-registered handlers.** No special code path. The processor looks up `__behavior_map` the same way it looks up `formatMessage`.
11. **The `call` behavior never hardcodes secrets.** Use `{{config.X}}` resolved from environment.
12. **The graph is editable live.** Add, remove, and modify pieces and wires without reload. State preserved.
13. **Piece isolation is guaranteed.** Testing a piece never writes to stores, emits events, or triggers downstream processing.

---

## The Three Packages

| Package | Depends on | Owns |
|---|---|---|
| `@vict/engine` | Nothing | Graph storage. Delivery loop. Shape checker. Live editing. Delivery primitives (sequential, parallel, suspended, collected). |
| `@vict/lang-*` | `@vict/engine` | grammar.yaml. Processors (one per type). Contract enforcement. State management. Effect execution. Behavior execution. |
| `@vict/runtime` | `@vict/engine` | Boot from app.yaml. Language discovery. Phonology merging. HTTP surface. Combined validator and processor. |

### The governance test

```
Engine question:     "Does this code need to know what a type MEANS?"
  If yes → language module.
  If no  → engine is fine.

Language question:   "Does this code need to know about another language?"
  If yes → runtime.
  If no  → language module is fine.

Runtime question:    "Does this code make a domain decision?"
  If yes → delegate to language module.
  If no  → runtime is fine.
```

### What lives where

| Concern | Package |
|---|---|
| Store a raw node | engine |
| Deliver signal (sequential, parallel, suspended, collected) | engine |
| Check if shape A satisfies shape B | engine (ShapeChecker) |
| Add/remove nodes and edges on a running graph | engine |
| Check if a type is real | language module (from its grammar.yaml) |
| Check if two types can connect | language module (from its grammar.yaml) |
| Parse grammar.yaml | language module |
| Process a node when activated | language module |
| Enforce handler output contract | language module |
| Execute a declarative behavior | language module |
| Manage state (stores) | language module |
| Boot the app | runtime |
| Merge multiple languages | runtime |
| Serve HTTP endpoints | runtime |
| Serve grammar.yaml over HTTP | runtime (reads from language modules) |
