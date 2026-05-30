# Vict — Project Briefing

**Version:** 3.2
**Updated:** 2026-05-27

---

## What This Is

Vict is a graph-execution framework where apps are declared in YAML and run by a dumb engine. You don't write control flow. You declare pieces, wires, and handlers — the engine walks the graph. The framework targets developers building interactive apps (messengers, tools, agents) who want to define app structure as data and plug in behavior as code.

The framework is organized as a monorepo of independent packages. Architecture decisions are documented in `docs/spec/02-principles.md` — read that before making any structural changes.

---

## Tech Stack

- TypeScript 5 (ES2022, ESM) — language
- Vitest 3 — test runner
- js-yaml 4 — YAML parsing (grammar + lang-space only, never engine)
- Node.js 24 — runtime
- `file:` links — monorepo package resolution (no workspaces, no lerna)

---

## Git Setup

**Each package has its own independent git repo.** The root directory also has a git repo for docs, specs, and top-level files.

```
Vict/                    ← git repo: docs, specs, AGENTS.md
├── engine/              ← git repo: @vict/engine source + tests
├── grammar/             ← git repo: @vict/grammar source + tests
├── lang-app/            ← git repo: @vict/lang-app source + tests
├── lang-ai/             ← git repo: @vict/lang-ai source + tests
├── lang-space/          ← git repo: @vict/lang-space source + tests
├── runtime/             ← git repo: @vict/runtime source + tests
├── agent/               ← git repo: @vict/agent source + tests
└── docs/                ← tracked in root repo only
```

**What to commit where:**

| What | Where to commit |
|---|---|
| Package source code, tests, package.json | `cd <package> && git add && git commit` |
| Spec docs | `cd Vict && git add docs/ && git commit` |
| AGENTS.md | `cd Vict && git commit` |

---

## Architecture

### The Layers

```
Layer 3 — App         YAML blueprints + handler code
Layer 2 — Language   Type systems, processors, behaviors, state, validators
Layer 1 — Engine      Dumb graph: nodes, edges, delivery loop, contracts, plugs
```

The root principle: **the engine delivers, the grammar decides, the app declares.** Full principles in `docs/spec/02-principles.md`.

### Directory Map

```
Vict/
├── engine/              ← @vict/engine — graph, delivery, contracts, plugs
│   └── src/
│       ├── types.ts     ← THE shared vocabulary. Start here.
│       ├── engine.ts    ← GraphEngine — 3 plugs + live editing + test
│       ├── grammar-slot.ts ← Triple-plug: validator + processor + editor
│       ├── editor.ts    ← EditorSystem — atomic live editing
│       ├── shape-checker.ts ← Contract shape validation
│       ├── runtime.ts   ← Delivery loop (4 modes: sequential, parallel, suspended, collected)
│       ├── loader.ts    ← Blueprint validation + loading
│       ├── node.ts       ← Node CRUD
│       ├── edge.ts       ← Edge CRUD + outgoing/incoming indexes
│       └── composition.ts ← Parent-child node relationships
│
├── grammar/             ← @vict/grammar — shared parsing + validation
│   └── src/
│       ├── parsing/      ← grammar-parser, blueprint-parser, app-parser
│       ├── validation/   ← validateEdge, validateGraph, contract validation
│       ├── structure/    ← piece + flow structure validation
│       ├── boot/         ← boot-data, type-merger
│       └── types.ts      ← Piece, Flow, Connection, ContractDefinition
│
├── lang-app/            ← @vict/lang-app — app-flow language module
│   ├── grammar.yaml     ← Types: source, function, sink, store, external, fan, gate, join
│   └── src/
│       ├── grammar.ts    ← AppGrammar (GrammarDefinition + BootableGrammar)
│       ├── behaviors.ts  ← 7 built-in behaviors: map, call, write, route, pick, default, template
│       ├── data-layer.ts ← Reactive stores
│       ├── handler-registry.ts ← Named handler lookup
│       ├── effects.ts    ← Pre/wrap/post effect runner
│       ├── params.ts     ← Expression resolution
│       └── processors/   ← source, function, sink, store, external, fan, gate, join
│
├── lang-ai/             ← @vict/lang-ai — Pi SDK agent language module
│   ├── grammar.yaml     ← Types: chat-input, agent, chat-store, session-control
│   └── src/
│       ├── grammar.ts    ← PiServiceGrammar (GrammarDefinition + BootableGrammar)
│       ├── service.ts    ← Pi SDK session wrapper
│       ├── chat-store.ts ← Chat message store
│       └── processors/   ← chat-input, agent, chat-store, session-control
│
├── lang-space/          ← @vict/lang-space — spatial layout language module
│   ├── grammar.yaml     ← Types: container, area, overlay
│   └── src/
│       ├── grammar.ts    ← LayoutGrammar (GrammarDefinition)
│       ├── parser.ts     ← Layout YAML parser (unique format)
│       ├── renderer.ts   ← Tree renderer
│       ├── layout-engine.ts ← Layout resolution engine
│       └── validators.ts ← Layout-specific structural validation
│
├── runtime/             ← @vict/runtime — boot + HTTP
│   └── src/
│       ├── boot.ts       ← boot() — single-language boot
│       ├── multi-boot.ts ← bootMulti() — multi-language boot
│       ├── http.ts        ← serve() — 10 HTTP endpoints
│       ├── cli.ts         ← Convention-based CLI boot
│       ├── app-instance.ts ← toServable() bridge
│       ├── combined-grammar.ts ← GrammarDefinition dispatcher for multi-boot
│       ├── combined-validator.ts ← Validator dispatcher
│       ├── combined-processor.ts ← Processor dispatcher
│       └── combined-editor.ts    ← Editor dispatcher (pass-through)
│
├── agent/               ← @vict/agent — agent-facing tools
│   └── src/
│       ├── briefing.ts   ← Grammar type/contract/behavior merger
│       ├── trace.ts      ← Graph trace from any piece
│       ├── operator.ts   ← Typed HTTP client for all endpoints
│       ├── healer.ts     ← Diagnose + fix broken flows
│       ├── cli.ts        ← CLI shell over operator (21 commands)
│       └── protocols.ts  ← Interaction patterns (build, debug, iterate, onboard, playbook, heal)
│
└── docs/                ← Design docs (spec/, plan/, work/)
```

### Dependency Graph

```
engine       → (nothing)
grammar      → engine, js-yaml
lang-app     → engine, grammar
lang-ai      → engine, grammar
lang-space   → engine, grammar, js-yaml
runtime      → engine, grammar
agent        → engine, grammar
kit-svelte   → lang-app, lang-space, runtime
```

Dependencies flow downward. Engine is the leaf. No upward imports. No sideways imports between language modules.

### Read These First

| Purpose | File |
|---|---|
| The shared vocabulary | `engine/src/types.ts` |
| Framework principles | `docs/spec/02-principles.md` |
| How boot works | `runtime/src/boot.ts` |
| How multi-grammar boot works | `runtime/src/multi-boot.ts` |
| How a language module is structured | `lang-app/src/grammar.ts` |
| How the HTTP surface works | `runtime/src/http.ts` |
| How a grammar.yaml is structured | `lang-app/grammar.yaml` |
| How contracts work | `engine/src/shape-checker.ts` |
| How behaviors work | `lang-app/src/behaviors.ts` |
| How live editing works | `engine/src/editor.ts` |
| How delivery modes work | `engine/src/runtime.ts` |
| Agent briefing + trace | `agent/src/briefing.ts`, `agent/src/trace.ts` |
| **Creating new languages** | `docs/spec/11-language-creation.md` |
| **Creating playbooks** | `docs/spec/13-playbook-creation.md` |
| **Evaluating languages** | `docs/spec/12-evaluation-loop.md` |
| **Language validation** | `POST /language/validate` or `vict language-validate` |

---

## Cross-Framework Wiring

### The HTTP Surface: How Agents Use a Running App

Runtime exposes apps over HTTP. An agent can discover the app, test it, inspect state, edit the live graph, debug failures — all without reading source code. State persists between calls.

**HTTP Endpoints:**

| Method | Path | What agents get |
|---|---|---|
| `GET` | `/grammar` | Grammar types and connection rules |
| `GET` | `/state` | Full state: pieces, flows, data stores, event log |
| `GET` | `/layout` | Parsed layout screens (empty if no layout grammar) |
| `GET` | `/graph` | Current live graph as YAML |
| `POST` | `/execute` | Inject data at a node, get structured result with events |
| `POST` | `/check` | Validate a blueprint YAML without loading it |
| `POST` | `/edit` | Batch add/remove nodes and edges atomically |
| `POST` | `/test/:id` | Run a piece in isolation (no side effects) |
| `GET` | `/trace/:id` | Follow graph from a piece |
| `GET` | `/event-log` | Recorded engine events since boot |
| `DELETE` | `/event-log` | Clear event history |
| `GET` | `/playbooks` | Playbook catalog + composition hints |
| `GET` | `/playbooks/:name` | Full playbook entry with graph, choices, variants |
| `POST` | `/resume/:gateId` | Resume a suspended gate |
| `GET` | `/language` | List all loaded languages with summary |
| `GET` | `/language/:id` | Full detail of one language |
| `POST` | `/language/validate` | Validate a proposed grammar.yaml |

**Starting the server:**

```bash
npx tsx runtime/src/cli.ts ./my-app --port=4321
```

**Debugging with the event log:**
```bash
curl -X DELETE localhost:4321/event-log          # clear
curl -X POST localhost:4321/execute -d '{...}'    # execute
curl localhost:4321/event-log                     # read the trace
```

### Boot Sequence

The runtime orchestrates a fixed lifecycle:

```
1. Grammar factory builds { grammar, parsedBlueprint }
2. preBoot(grammar, data)       → Grammar populates pieces/flows for validation
3. engine.registerGrammar()     → Grammar plugs into engine (3 plugs: validator, processor, editor)
4. engine.load(blueprint)       → Engine builds graph, validates against grammar rules
5. boot(grammar, data, edges)   → Grammar initializes with full engine access
6. Return AppInstance           → Ready for injection, inspection, HTTP serving
```

For multi-grammar: same sequence, but `CombinedGrammar` wraps all grammars first, then the engine runs one merged graph.

Key files: `runtime/src/boot.ts` (single), `runtime/src/multi-boot.ts` (multi).

---

## Project Decisions

- `@vict/grammar` owns all generic parsing and validation — language modules import from it, not duplicate it
- Handler code lives in the app directory, not in grammar packages — grammar owns the mechanism, app owns the content
- No boot factories — runtime constructs grammars directly from `parseGrammar()` + `parseBlueprint()`
- No Lerna, no npm workspaces — packages use `file:` links for local resolution
- Docs in `docs/` follow a concept → spec → plan pipeline — docs describe intent and direction, code describes reality. When they disagree, trust the code.
- Blueprint YAML uses v4-B flat format (`pieces:`, `flows:`, `effects:` at top level) — legacy `fusion.pool` format still supported by parser

---

## Rules & Constraints

### Architecture

- Engine has zero dependencies — it's the leaf of the graph
- Engine never interprets `node.type` or `node.properties` — all meaning comes from the language module
- Language modules never import from each other — zero sideways dependencies
- Language modules never import from runtime — zero upward dependencies
- `@vict/grammar` is the ONLY shared package between language modules
- Invalid blueprints don't stay loaded — loader clears everything on failure
- `CombinedGrammar` is a pure dispatcher — no logic of its own

### Circuit Breakers

- Test counts by package: engine (184), grammar (77), lang-app (194), lang-ai (40), lang-space (61), lang-supabase (86), runtime (267), agent (350), kit-svelte (47) = **1,306 total**
- A grammar.yaml change requires updating the grammar's `GrammarData` type and its validators

### DO / DO NOT

- DO read `docs/spec/02-principles.md` before making structural decisions
- DO run tests in the package you're modifying before and after changes
- DO follow the concept → spec → plan pipeline for new features (see docs/)
- DO NOT add dependencies to the engine package
- DO NOT let language modules depend on each other's logic
- DO NOT hardcode type names or connection rules in TypeScript when they belong in grammar.yaml
- DO NOT change `GrammarDefinition`, `ProcessResult`, or `ErrorResult` without checking all language modules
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

Two grammars registered the same type name. Type names must be globally unique across all grammars in an app.

### "Handler not found"

1. Check handler name matches between blueprint YAML (`handler: send-message`) and handler registration
2. Check the handler export — must be registered via `grammar.handlerRegistry.registerHandler()`
3. For CLI convention-based boot: handler file must export `handler` or `default`

---

## Reference

### Quick Commands

```bash
cd engine && npm test       # 184 tests
cd grammar && npm test      # 77 tests
cd lang-app && npm test     # 191 tests
cd lang-ai && npm test      # 40 tests
cd lang-space && npm test   # 61 tests
cd runtime && npm test      # 257 tests
cd agent && npm test        # 338 tests
cd kit-svelte && npm test   # 47 tests
```

### Useful Grep Patterns

```bash
# Find all grammar type definitions
grep -rn "name:" */grammar.yaml

# Find all processor implementations
find . -path '*/processors/*.ts' | grep -v node_modules

# Find all GrammarDefinition implementations
grep -rn "implements.*GrammarDefinition\|implements.*BootableGrammar" */src/

# Find cross-grammar connections
grep -rn "cross-connections\|crossConnections" --include="*.yaml" --include="*.ts"

# Verify engine doesn't interpret types
grep -rn "node.type" engine/src/ | grep -v "types.ts"
```

---

## Document History

- **v3.0** (2026-05-26) — Language platform: added `/language` surface, language creation guide, restructured phases 15–17
- **v2.0** (2026-05-22) — v4-B clean up: renamed packages, deleted gateway/ara-studio, added grammar/agent
- **v1.0** (2026-05-19) — Initial version