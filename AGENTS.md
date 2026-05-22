# Vict — Project Briefing

**Version:** 1.0
**Updated:** 2026-05-19

---

## What This Is

Vict is a graph-execution framework where apps are declared in YAML and run by a dumb engine. You don't write control flow. You declare pieces, connections, and handlers — the engine walks the graph. The framework targets developers building interactive apps (messengers, tools, agents) who want to define app structure as data and plug in behavior as code.

The framework is organized as a monorepo of independent packages. Three are stable core (engine, runtime, gateway). Four are in progress (app-flow, cli, pi-service, messenger). Architecture decisions are documented in `PRINCLES.md` — read that before making any structural changes.

---

## Tech Stack

- TypeScript 5 (ES2022, ESM) — language
- Vitest 3 — test runner
- js-yaml 4 — YAML parsing (grammar packages only, never engine)
- Node.js 24 — runtime
- `file:` links — monorepo package resolution (no workspaces, no lerna)

---

## Git Setup

**Each package has its own independent git repo.** The root directory also has a git repo for docs, specs, and top-level files.

```
Vict/                    ← git repo: docs, specs, AGENTS.md, PRINCIPLES.md
├── engine/              ← git repo: @vict/engine source + tests
├── app-flow/            ← git repo: @vict/app-flow source + tests
├── pi-service/          ← git repo: @vict/pi-service source + tests
├── layout/              ← git repo: @vict/layout source + tests
├── runtime/             ← git repo: @vict/runtime source + tests
├── gateway/             ← git repo: @vict/gateway source + tests
├── ara-studio/          ← git repo: demo app (not a framework package)
└── docs/                ← tracked in root repo only
```

**What to commit where:**

| What | Where to commit |
|---|---|
| Package source code, tests, package.json | `cd <package> && git add && git commit` |
| Spec docs (v4-B, v4-A, etc.) | `cd Vict && git add docs/ && git commit` |
| Migration map, phase prompts | `cd Vict && git add docs/fundementals/v4-B/ && git commit` |
| AGENTS.md, PRINCIPLES.md | `cd Vict && git commit` |

**Before starting any phase:** commit all changes in every repo so you have a clean baseline.

```bash
# Quick check
for d in engine app-flow pi-service layout runtime gateway; do
  echo "=== $d ===" && cd Vict/$d && git status --short && cd ..
done
cd Vict && git status --short
```

---

## Architecture

### The Three Layers

```
Layer 3 — App         YAML blueprints + handler code
Layer 2 — Grammar     Type systems, processors, validators, YAML parsers
Layer 1 — Engine      Dumb graph: nodes, edges, delivery loop
```

The root principle: **the engine delivers, the grammar decides, the app declares.** Full principles in `PRINCIPLES.md`.

### Directory Map

```
Vict/
├── engine/              ← @vict/engine — graph storage, traversal, contracts (STABLE)
│   └── src/
│       ├── types.ts     ← THE shared vocabulary. Start here.
│       ├── engine.ts    ← GraphEngine facade
│       ├── grammar-slot.ts  ← Single-grammar plug slot
│       ├── loader.ts    ← Blueprint validation + loading
│       ├── runtime.ts   ← Delivery loop (inject → process → deliver → repeat)
│       ├── node.ts      ← Node CRUD
│       ├── edge.ts      ← Edge CRUD + outgoing/incoming indexes
│       └── composition.ts ← Parent-child node relationships
│
├── app-flow/            ← @vict/app-flow — app-flow grammar (WIP)
│   ├── grammar.yaml     ← Type definitions, connection rules, effect phases
│   └── src/
│       ├── grammar.ts   ← AppGrammar (BootableGrammar)
│       ├── parser.ts    ← YAML parser (grammar owns its format)
│       ├── boot-factory.ts ← createAppFlowEntry()
│       ├── data-layer.ts   ← Reactive stores
│       ├── handler-registry.ts ← Named handler lookup
│       ├── effects.ts   ← Pre/wrap/post effect runner
│       ├── validators.ts   ← Edge + graph validation
│       ├── params.ts    ← {{storeId.field}} resolution
│       └── processors/  ← input, function, output, data, external
│
├── cli/                 ← @vict/cli — terminal interaction grammar (WIP)
│   ├── cli-grammar.yaml ← Types: menu, action
│   └── src/
│       ├── cli-grammar.ts  ← CliGrammar (BootableGrammar)
│       ├── parser.ts       ← CLI YAML parser
│       ├── run.ts          ← Terminal interaction loop (uses RunnableApp)
│       └── processors/     ← menu, action
│
├── pi-service/          ← @vict/pi-service — Pi SDK agent grammar (WIP)
│   ├── grammar.yaml     ← Types: chat-input, agent, chat-store, session-control
│   └── src/
│       ├── grammar.ts   ← PiServiceGrammar (BootableGrammar)
│       ├── service.ts   ← Pi SDK session wrapper
│       ├── boot-factory.ts ← createPiServiceEntry()
│       └── processors/  ← chat-input, agent, chat-store, session-control
│
├── runtime/             ← @vict/runtime — boot orchestration (STABLE)
│   └── src/
│       ├── runtime.ts      ← boot() — single-grammar boot
│       ├── multi-runtime.ts ← bootMulti() — multi-grammar boot
│       ├── combined-grammar.ts ← Pure dispatcher, no logic of its own
│       ├── app-parser.ts   ← app.yaml parser
│       └── types.ts        ← AppInstance, MultiAppInstance, Servable shapes
│
├── gateway/             ← @vict/gateway — HTTP bridge for agents (STABLE)
│   └── src/
│       ├── gateway.ts   ← serve() — takes Servable, exposes over HTTP
│       ├── cli.ts       ← Convention-based boot for app-flow apps
│       └── types.ts     ← Servable contract
│
├── messenger/           ← Demo multi-grammar app (CLI + app-flow)
│   ├── app.yaml         ← Multi-grammar declaration
│   ├── blueprint.yaml   ← App-flow pieces and flows
│   ├── cli.yaml         ← CLI menu and actions
│   └── handlers/        ← App-specific handler code
│
├── docs/                ← Design docs (concept → spec → plan per feature)
├── PRINCIPLES.md        ← Framework principles — READ THIS
└── agents/              ← Pi agent configurations
```

### Dependency Graph

```
messenger → runtime, cli, app-flow
gateway   → runtime (devDep: app-flow)
pi-service → engine, runtime, app-flow, @earendil/pi-coding-agent
runtime   → engine, app-flow, js-yaml
app-flow  → engine, js-yaml
cli       → engine, js-yaml
engine    → (nothing)
```

Dependencies flow downward. Engine is the leaf. No upward imports.

### Read These First

| Purpose | File |
|---|---|
| The shared vocabulary | `engine/src/types.ts` |
| Framework principles | `PRINCIPLES.md` |
| How boot works | `runtime/src/runtime.ts` |
| How multi-grammar works | `runtime/src/multi-runtime.ts` + `runtime/src/combined-grammar.ts` |
| How a grammar is structured | `app-flow/src/grammar.ts` |
| How agents talk to a running app | `gateway/src/gateway.ts` + `gateway/src/types.ts` |
| How a grammar.yaml is structured | `app-flow/grammar.yaml` |
| How a blueprint.yaml is structured | `messenger/blueprint.yaml` |
| How a multi-grammar app is declared | `messenger/app.yaml` |

---

## Cross-Framework Wiring

### The Gateway: How Agents Use a Running App

The gateway is the agent's front door. It takes a `Servable` (any booted app) and exposes it over HTTP. An agent can discover the app, test it, inspect state, validate changes, debug failures — all without reading source code. State persists between calls.

```
Agent workflow:
  1. describe()  → learn the rules (types, connections)
  2. inspect()   → see the full state (pieces, stores, events)
  3. check()     → validate a blueprint before loading
  4. execute()    → fire test payloads and see what happens
  5. event-log    → trace exactly what broke
  6. fix → repeat
```

**The Servable contract:**

| Method | Path | What agents get |
|---|---|---|
| `GET` | `/describe` | Grammar types and connection rules |
| `GET` | `/inspect` | Full state: pieces, flows, data stores, event log |
| `POST` | `/execute` | Inject data at a node, get structured result with events |
| `POST` | `/check` | Validate a blueprint YAML without loading it |
| `GET` | `/event-log` | Recorded engine events since boot |
| `DELETE` | `/event-log` | Clear event history |

**Starting the gateway:**

For app-flow apps (convention-based discovery of `blueprint.yaml`, `handlers/*.ts`, `effects/*.ts`):
```bash
npx tsx gateway/src/cli.ts ./my-app --port 4321
```

For other grammars (pi-service, custom), three lines:
```typescript
const entry = createPiServiceEntry({ blueprintYaml, piServiceConfig });
const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });
const gateway = await serve(app, { port: 4321 });
```

**Debugging with the event log:**
```bash
curl -X DELETE localhost:4321/event-log          # clear
curl -X POST localhost:4321/execute -d '{...}'    # execute
curl localhost:4321/event-log                     # read the trace
```

Key file: `gateway/src/types.ts` — the `Servable` interface is the contract between any agent and any Vict app.

### Boot Sequence: How an App Comes Alive

The runtime orchestrates a fixed lifecycle. The sequence matters — validation needs populated grammar state, and full activation needs engine edge access.

```
1. Grammar factory builds { grammar, parsedBlueprint }
2. preBoot(grammar, data)     → Grammar populates pieces/flows for validation
3. engine.registerGrammar()   → Grammar plugs into engine
4. engine.load(blueprint)     → Engine builds graph, validates against grammar rules
5. boot(grammar, data, edges) → Grammar initializes with full engine access
6. Return AppInstance          → Ready for injection, inspection, gateway serving
```

For multi-grammar: same sequence, but `CombinedGrammar` wraps all grammars first, then the engine runs one merged graph.

Key files: `runtime/src/runtime.ts` (single), `runtime/src/multi-runtime.ts` (multi).

### Cross-Grammar Connections

When an app uses multiple grammars (e.g., CLI + app-flow), connections between them are declared in `app.yaml`, not in grammar code:

```yaml
# app.yaml
cross-connections:
  - from: cli.action
  - to: app-flow.input
```

`CombinedGrammar` validates and routes these. Individual grammars don't know about each other.

Key file: `runtime/src/combined-grammar.ts`

---

## Project Decisions

- Grammar.yaml and blueprint.yaml share the same format across grammars — app-flow's parser is reused by pi-service for blueprint parsing
- Handler code lives in the app directory (`messenger/handlers/`), not in grammar packages — grammar owns the mechanism, app owns the content
- Each grammar provides a boot factory (`createAppFlowEntry`, `createPiServiceEntry`) — the runtime never constructs a grammar directly
- No Lerna, no npm workspaces — packages use `file:` links for local resolution
- Docs in `docs/` follow a concept → spec → plan pipeline — docs describe intent and direction, code describes reality. When they disagree, trust the code.
- Some docs still reference `@ara` (old name) instead of `@vict` — these haven't been migrated yet
- Features described in docs but not in code (input staging, screen grammar, navigation grammar) are direction, not reality

---

## Rules & Constraints

### Architecture

- Engine has zero dependencies — it's the leaf of the graph
- Engine never interprets `node.type` or `node.properties` — all meaning comes from the grammar
- Grammars never import from each other's packages (known gap: pi-service imports DataLayer from app-flow — see PRINCIPLES.md gaps)
- Invalid blueprints don't stay loaded — loader clears everything on failure
- `CombinedGrammar` is a pure dispatcher — no logic of its own

### Circuit Breakers

- Test counts by package: engine (91), app-flow (105), runtime (46) — check before and after changes
- A grammar.yaml change requires updating the grammar's `GrammarData` type and its validators

### DO / DO NOT

- DO read `PRINCIPLES.md` before making structural decisions — it's the ruler this framework measures against
- DO run tests in the package you're modifying before and after changes
- DO follow the concept → spec → plan pipeline for new features (see docs/)
- DO implement `BootableGrammar` when a grammar needs multi-grammar boot
- DO NOT add dependencies to the engine package
- DO NOT let grammars depend on each other's logic
- DO NOT hardcode type names or connection rules in TypeScript when they belong in grammar.yaml
- DO NOT change `GrammarDefinition`, `ProcessResult`, or `ErrorResult` without checking all grammars
- DO NOT trust docs over code — when they disagree, code is reality

---

## When Things Go Wrong

### "Blueprint load failed"

1. Read the error message — it's specific (duplicate ID, invalid connection, missing piece)
2. Check `grammar.yaml` — does the piece type exist? Is the connection in `validConnections`?
3. Check the grammar's `preBoot()` — were pieces populated before `engine.load()`?
4. Run `engine.check(proposedBlueprint)` to validate without loading

### "Tests failing after a grammar change"

1. Which test files? Processors → processor tests. Connections → validator tests. Boot → runtime tests.
2. Check blast radius — did you touch `GrammarDefinition` or `ProcessResult`? If yes, run all packages' tests.
3. Check grammar.yaml — if you added a type, you need a processor and a case in the grammar's `processNode` switch.

### "Type conflict error in multi-grammar boot"

Two grammars registered the same type name. Type names must be globally unique across all grammars in an app. Rename the type in one grammar's `grammar.yaml` and its processors.

### "Handler not found"

1. Check handler name matches between blueprint YAML (`handler: send-message`) and handler file (`handlers/send-message.ts`)
2. Check the handler export — must be `export handler` or `export default`
3. Check boot factory — handler must be passed into `createAppFlowEntry({ handlers: {...} })`

### "preBoot / boot order wrong"

The sequence is preBoot → registerGrammar → load → boot. Getting this wrong means validation runs against empty grammar state. This is orchestrated by the runtime — if you're booting manually, follow `runtime/src/runtime.ts` as the reference.

---

## Reference

### Quick Commands

```bash
cd engine && npm test       # 91 tests
cd app-flow && npm test     # 105 tests
cd runtime && npm test      # 46 tests
cd gateway && npm test      # gateway tests
cd cli && npm test          # cli tests
cd pi-service && npm test   # pi-service tests
```

### Useful Grep Patterns

```bash
# Find all grammar type definitions
grep -rn "name:" */grammar.yaml */cli-grammar.yaml

# Find all processor implementations
find . -path '*/processors/*.ts' | grep -v node_modules

# Find all GrammarDefinition implementations
grep -rn "implements.*GrammarDefinition\|implements.*BootableGrammar" */src/

# Find cross-grammar connections
grep -rn "cross-connections\|crossConnections" --include="*.yaml" --include="*.ts"

# Find the dumb test — engine should never interpret types
grep -rn "node.type" engine/src/
# (should return nothing — engine is dumb)
```

---

## Document History

- **v1.0** (2026-05-19) — Initial version
