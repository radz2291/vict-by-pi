# Vict v4-B Migration Map

**Generated:** 2026-05-22
**Status:** Phase 0 — Exploration and documentation only

---

## 1. Current State Summary

### Packages (6)

| Package | Tests | Status |
|---|---|---|
| `engine` | 91 passing | STABLE |
| `app-flow` | 105 passing | STABLE |
| `pi-service` | 36 passing | STABLE |
| `layout` | 64 passing | STABLE |
| `runtime` | 40 passing, 1 file FAILING | STABLE (multi-runtime.test.ts fails — missing `../../cli/src/index.js`) |
| `gateway` | 9 passing | STABLE |
| **Total** | **345 passing** | |

### Current Dependency Graph

```
engine       → (nothing)
app-flow     → engine, js-yaml
pi-service   → engine, runtime, js-yaml, @earendil/pi-coding-agent
              devDep: gateway
layout       → engine, js-yaml
runtime      → engine, js-yaml
              devDep: app-flow
gateway      → runtime
              devDep: app-flow
```

**Notable violations of v4-B rules:**
- `pi-service` depends on `@vict/runtime` upward (should only depend on engine + grammar)
- Validation logic is duplicated across `app-flow/validators.ts`, `pi-service/validators.ts`, and `layout/validators.ts`
- YAML parsing is duplicated across `app-flow/parser.ts`, `pi-service/parser.ts`, and `layout/parser.ts`
- `GrammarDefinition` is one fat interface; v4-B splits into `Validator + Processor + Editor`

### v4-B Target Dependency Graph

```
@vict/engine       → (nothing)
@vict/grammar      → @vict/engine
@vict/lang-app     → @vict/engine, @vict/grammar
@vict/lang-ai      → @vict/engine, @vict/grammar
@vict/lang-space   → @vict/engine, @vict/grammar
@vict/runtime      → @vict/engine, @vict/grammar
@vict/agent        → @vict/engine, @vict/grammar
```

---

## 2. File-by-File Migration Map

### Destination: @vict/engine

The engine gains delivery modes (sequential, parallel, suspended, collected), live editing, piece testing, and three plugs (Validator, Processor, Editor) instead of the single GrammarSlot.

```
CURRENT: engine/src/types.ts
→ v4-B:  @vict/engine/src/types.ts
ACTION:  stays + modify
DETAILS:
  - Add DeliveryMode type: sequential | parallel | suspended | collected
  - Add Editor interface (validateNodeAddition, validateEdgeAddition, validateNodeRemoval)
  - Add Validator interface (validateEdge, validateGraph) — extracted from GrammarDefinition
  - Add Processor interface (processNode, processError) — extracted from GrammarDefinition
  - Add TestResult type
  - Add EditResult type
  - Keep: EngineNode, EngineEdge, ProcessResult, Target, ErrorResult, ValidationResult,
    BlueprintDefinition, NodeDefinition, EdgeDefinition, RuntimeEvent, LoadResult, LoggedEvent
  - Modify: GrammarDefinition becomes the 3 plugs above (breaking change)
  - Keep: ParsedBlueprintData, BootableGrammar (until runtime refactored)
  - Remove: GrammarSchema (replaced by @vict/grammar), RunnableApp (moved to runtime)
```

```
CURRENT: engine/src/node.ts
→ v4-B:  @vict/engine/src/node.ts
ACTION:  stays + modify
DETAILS:
  - Add methods for live editing: createOrThrow for incremental add
  - Existing create/read/update/delete/list/clear stay
  - No semantic changes
```

```
CURRENT: engine/src/edge.ts
→ v4-B:  @vict/engine/src/edge.ts
ACTION:  stays + modify
DETAILS:
  - Add methods for live editing support
  - Existing create/read/update/delete/list/getOutgoing/getIncoming/clear stay
  - No semantic changes
```

```
CURRENT: engine/src/composition.ts
→ v4-B:  @vict/engine/src/composition.ts
ACTION:  stays as-is
```

```
CURRENT: engine/src/grammar-slot.ts
→ v4-B:  @vict/engine/src/grammar-slot.ts
ACTION:  stays + modify
DETAILS:
  - Split into 3 plugs: setValidator(), setProcessor(), setEditor()
  - Current single-slot design becomes triple-plug design
  - GrammarSlot becomes PlugSystem or similar
  - Methods: validateEdge, validateGraph delegate to Validator plug
  - processNode, processError delegate to Processor plug
  - New: validateNodeAddition, validateEdgeAddition, validateNodeRemoval delegate to Editor plug
```

```
CURRENT: engine/src/loader.ts
→ v4-B:  @vict/engine/src/loader.ts
ACTION:  stays + modify
DETAILS:
  - Keep atomic load / check semantics
  - Keep loadWithModules for multi-language merging
  - Add incremental validation support for live editing
```

```
CURRENT: engine/src/runtime.ts
→ v4-B:  @vict/engine/src/runtime.ts
ACTION:  stays + modify
DETAILS:
  - Add 4 delivery modes: sequential (current), parallel, suspended, collected
  - Sequential = current behavior (deliver to targets one at a time)
  - Parallel = fire N targets simultaneously, await all
  - Suspended = pause execution, hold state, resume on external signal or timeout
  - Collected = accumulate K of N signals, emit when complete
  - Keep event logging, event listeners
  - Keep processNode recursive delivery
```

```
CURRENT: engine/src/engine.ts
→ v4-B:  @vict/engine/src/engine.ts
ACTION:  stays + modify
DETAILS:
  - Add setValidator(), setProcessor(), setEditor() methods (3 plugs)
  - Add live editing API: addNode(), addEdge(), removeNode(), removeEdge()
  - Add test() method for piece isolation testing
  - Keep all existing query methods (getNode, getEdge, getAllNodes, etc.)
  - Keep load(), check(), inject(), describe(), getEventLog(), clearEventLog()
```

```
CURRENT: engine/src/index.ts
→ v4-B:  @vict/engine/src/index.ts
ACTION:  stays + modify
DETAILS: Export new types (DeliveryMode, Editor, Validator, Processor, TestResult, EditResult)
```

```
CURRENT: engine/vitest.config.ts
→ v4-B:  @vict/engine/vitest.config.ts
ACTION:  stays as-is
```

---

### Destination: @vict/grammar (NEW)

Extracted from app-flow, pi-service, layout, and runtime. Owns: type validation, adjacency rules, contract shapes, piece definitions, flow validation, YAML parsing, type merging, app.yaml parsing.

```
CURRENT: app-flow/src/validators.ts
→ v4-B:  @vict/grammar/src/validation/types.ts
ACTION:  move to @vict/grammar + modify
DETAILS:
  - isConnectionValid() → generic type validation
  - validateEdge() → type-adjacency edge validation
  - validateGraph() stays (but pieceLookup becomes generic, not AppPiece-specific)
  - Generalize: remove AppPiece dependency, use generic Piece interface
```

```
CURRENT: app-flow/src/validators.ts (graph validation parts)
→ v4-B:  @vict/grammar/src/validation/graph.ts
ACTION:  move to @vict/grammar + modify
DETAILS:
  - Full graph validation logic extracted
  - Works with generic piece types, not AppPiece specifically
```

```
CURRENT: app-flow/src/blueprint-validators.ts
→ v4-B:  @vict/grammar/src/structure/piece.ts
ACTION:  move to @vict/grammar + modify
DETAILS:
  - validatePieceStructure(), validateDuplicateIds() → piece structure validation
  - Generalize: remove AppPiece dependency
  - Add contract definition validation (contract shapes)
```

```
CURRENT: app-flow/src/blueprint-validators.ts (connection/composition parts)
→ v4-B:  @vict/grammar/src/structure/flow.ts
ACTION:  move to @vict/grammar + modify
DETAILS:
  - validateConnectionReferences(), validateComposition() → flow validation
  - Generalize: remove AppPiece/AppConnection dependency
```

```
CURRENT: app-flow/src/parser.ts (parseGrammar)
→ v4-B:  @vict/grammar/src/parsing/grammar-parser.ts
ACTION:  move to @vict/grammar + modify
DETAILS:
  - parseGrammar() → parses grammar.yaml into type inventory + adjacency + contracts + guide
  - Generalize: remove app-flow-specific YAML shapes
  - Support new grammar.yaml format (id, types, contracts, behaviors, guide)
```

```
CURRENT: app-flow/src/parser.ts (parseBlueprint, parseModule, mergeModules)
→ v4-B:  @vict/grammar/src/parsing/blueprint-parser.ts
ACTION:  move to @vict/grammar + modify
DETAILS:
  - parseBlueprint() → parses blueprint.yaml into pieces, flows, effects
  - mergeModules() → blueprint merging
  - Generalize: remove app-flow-specific YAML shapes (fusion.pool → pieces)
  - Support new blueprint.yaml format (pieces, flows, effects at top level)
```

```
CURRENT: runtime/src/app-parser.ts
→ v4-B:  @vict/grammar/src/parsing/app-parser.ts
ACTION:  move to @vict/grammar + modify
DETAILS:
  - parseAppYaml() → parses app.yaml manifest
  - Support new app.yaml format (languages with module references, blueprints, cross-connections)
```

```
CURRENT: app-flow/src/types.ts (ParsedGrammar, GrammarTypeDefinition, etc.)
→ v4-B:  @vict/grammar/src/types.ts
ACTION:  move to @vict/grammar + modify
DETAILS:
  - Move shared types: ParsedGrammar, GrammarTypeDefinition, GrammarPropertyDefinition,
    GrammarEffectDefinition, ParsedBlueprint, ParsedModule, ParserValidationError
  - Add new types: ContractDefinition, ContractField, LanguageModule interface, Piece, Flow
  - Remove app-flow-specific types (WriteIntent, FunctionHandler, DataLayer, etc.)
```

```
CURRENT: (new)
→ v4-B:  @vict/grammar/src/boot/boot-data.ts
ACTION:  NEW
DETAILS: BootData, ParsedBlueprint types for the boot lifecycle
```

```
CURRENT: runtime/src/multi-runtime.ts (type merging logic)
→ v4-B:  @vict/grammar/src/boot/type-merger.ts
ACTION:  NEW (logic extracted from multi-runtime.ts)
DETAILS:
  - Merges type inventories from multiple language modules
  - Checks for type conflicts (same type name from different languages)
  - Merges valid connections
  - Handles cross-connections
```

```
CURRENT: (new)
→ v4-B:  @vict/grammar/src/index.ts
ACTION:  NEW
DETAILS: Public API exports for @vict/grammar
```

---

### Destination: @vict/lang-app (was app-flow)

Processing + Context for app-flow. Owns: processors, behaviors, effects, state, handler registry.

```
CURRENT: app-flow/src/grammar.ts
→ v4-B:  @vict/lang-app/src/module.ts
ACTION:  stays + modify (rename)
DETAILS:
  - AppGrammar → LanguageModule implementation
  - processNode() stays (switch on piece types)
  - preBoot()/boot() lifecycle stays
  - Remove GrammarDefinition implementation → implement LanguageModule
  - Types: source (was input), function, store (was data), sink (was output), external
  - Add: fan, gate, join types
```

```
CURRENT: app-flow/src/processors/input.ts
→ v4-B:  @vict/lang-app/src/processors/source.ts
ACTION:  stays + modify (rename)
DETAILS:
  - Rename: input → source
  - Keep: payload enrichment, params resolution, target building
  - Remove: navigation event emission (goesTo) — not in v4-B spec
```

```
CURRENT: app-flow/src/processors/function.ts
→ v4-B:  @vict/lang-app/src/processors/function.ts
ACTION:  stays + modify
DETAILS:
  - Add: built-in behavior support (check properties.behavior → behaviors.ts)
  - Add: output contract enforcement (validate against declared contract)
  - Add: error path support (check for error-output wires, construct error-signal)
  - Keep: handler lookup, pre-effects, caching, loading
```

```
CURRENT: app-flow/src/processors/output.ts
→ v4-B:  @vict/lang-app/src/processors/sink.ts
ACTION:  stays + modify (rename)
DETAILS:
  - Rename: output → sink
  - Keep: auto-write to source store
  - Remove: target building (sink is a leaf — no outgoing targets)
```

```
CURRENT: app-flow/src/processors/data.ts
→ v4-B:  @vict/lang-app/src/processors/store.ts
ACTION:  stays + modify (rename)
DETAILS:
  - Rename: data → store
  - Keep: write intent handling, reactive store reads
  - Keep: cross-scope delivery (stores feed functions across flow boundaries)
```

```
CURRENT: app-flow/src/processors/external.ts
→ v4-B:  @vict/lang-app/src/processors/external.ts
ACTION:  stays as-is
```

```
CURRENT: (new)
→ v4-B:  @vict/lang-app/src/processors/fan.ts
ACTION:  NEW
DETAILS: Fan processor — splits signal across array field, uses parallel delivery mode
```

```
CURRENT: (new)
→ v4-B:  @vict/lang-app/src/processors/gate.ts
ACTION:  NEW
DETAILS: Gate processor — suspends until external event or timeout, uses suspended delivery mode
```

```
CURRENT: (new)
→ v4-B:  @vict/lang-app/src/processors/join.ts
ACTION:  NEW
DETAILS: Join processor — waits for all expected inputs, uses collected delivery mode
```

```
CURRENT: (new)
→ v4-B:  @vict/lang-app/src/behaviors.ts
ACTION:  NEW
DETAILS:
  - 7 built-in behavior implementations: map, call, write, route, pick, default, template
  - No DSL — each behavior is a plain async function
  - Called by function processor when properties.behavior is present
```

```
CURRENT: app-flow/src/data-layer.ts
→ v4-B:  @vict/lang-app/src/state.ts
ACTION:  stays + modify (rename)
DETAILS:
  - Rename: data-layer.ts → state.ts, DataLayer → StateManager
  - MemoryDataStore stays
  - Keep: write intents, reactive subscriptions
  - init() filters for 'store' type (was 'data')
```

```
CURRENT: app-flow/src/handler-registry.ts
→ v4-B:  @vict/lang-app/src/handler-registry.ts
ACTION:  stays as-is
```

```
CURRENT: app-flow/src/effects.ts
→ v4-B:  @vict/lang-app/src/effects.ts
ACTION:  stays as-is
```

```
CURRENT: app-flow/src/params.ts
→ v4-B:  @vict/lang-app/src/params.ts
ACTION:  stays as-is
```

```
CURRENT: app-flow/src/types.ts (app-flow-specific types only)
→ v4-B:  @vict/lang-app/src/types.ts
ACTION:  stays + modify
DETAILS:
  - Keep app-flow-specific: AppPiece (rename Piece), AppFlow (rename Flow), AppEffect (rename Effect)
  - Keep: FunctionHandler, EffectHandler, ExternalHandler, HandlerContext, ProcessorContext
  - Keep: WriteIntent, IDataStore, DataStoreFactory, GrammarEvent, GrammarEventType
  - Remove: ParsedGrammar, GrammarTypeDefinition, etc. (moved to @vict/grammar)
  - Remove: ParsedBlueprint, ParsedModule (moved to @vict/grammar)
```

```
CURRENT: app-flow/src/boot-factory.ts
→ v4-B:  (none)
ACTION:  DELETE
REASON:  v4-B eliminates boot factories. Runtime boots from app.yaml directly, discovers language modules.
```

```
CURRENT: app-flow/src/index.ts
→ v4-B:  @vict/lang-app/src/index.ts
ACTION:  stays + modify
DETAILS: Remove boot factory exports, remove parser exports (moved to @vict/grammar), add module/behavior exports
```

```
CURRENT: app-flow/grammar.yaml
→ v4-B:  @vict/lang-app/grammar.yaml
ACTION:  stays + modify
DETAILS:
  - Rename types: input→source, output→sink, data→store
  - Add types: fan, gate, join
  - Add: contracts section, behaviors section, guide section
  - New format per 01-PROPOSAL.md grammar.yaml spec
```

---

### Destination: @vict/lang-ai (was pi-service)

Processing + Context for AI agents. Owns: chat processors, Pi SDK service wrapper, chat store.

```
CURRENT: pi-service/src/grammar.ts
→ v4-B:  @vict/lang-ai/src/module.ts
ACTION:  stays + modify (rename)
DETAILS:
  - PiServiceGrammar → LanguageModule implementation
  - Keep: PiService integration, event bridging, chat-store management
  - Remove: GrammarDefinition implementation → implement LanguageModule
  - Remove: direct validator imports → use @vict/grammar
  - Keep: all grammar methods (steer, followUp, abort, setModel, etc.)
```

```
CURRENT: pi-service/src/processors/chat-input.ts
→ v4-B:  @vict/lang-ai/src/processors/chat-input.ts
ACTION:  stays as-is
DETAILS: Keeps chat-input type name (pi-service has its own type names, not affected by input→source rename)
```

```
CURRENT: pi-service/src/processors/agent.ts
→ v4-B:  @vict/lang-ai/src/processors/agent.ts
ACTION:  stays as-is
```

```
CURRENT: pi-service/src/processors/chat-store.ts
→ v4-B:  @vict/lang-ai/src/processors/chat-store.ts
ACTION:  stays as-is
```

```
CURRENT: pi-service/src/processors/session-control.ts
→ v4-B:  @vict/lang-ai/src/processors/session-control.ts
ACTION:  stays as-is
```

```
CURRENT: pi-service/src/service.ts
→ v4-B:  @vict/lang-ai/src/service.ts
ACTION:  stays as-is
DETAILS: PiService wraps Pi SDK — no changes needed
```

```
CURRENT: pi-service/src/chat-store.ts
→ v4-B:  @vict/lang-ai/src/chat-store.ts
ACTION:  stays as-is
```

```
CURRENT: pi-service/src/validators.ts
→ v4-B:  (none — @vict/grammar)
ACTION:  DELETE from pi-service
REASON:  Validation moves to @vict/grammar. pi-service validators are nearly identical to app-flow validators.
         Any pi-service-specific validation (e.g., session-control.command required) moves to lang-ai module.
```

```
CURRENT: pi-service/src/parser.ts
→ v4-B:  (none — @vict/grammar)
ACTION:  DELETE from pi-service
REASON:  Blueprint parsing moves to @vict/grammar. pi-service uses same fusion.pool/flows format as app-flow.
         The grammar package's blueprint-parser handles both.
```

```
CURRENT: pi-service/src/types.ts
→ v4-B:  @vict/lang-ai/src/types.ts
ACTION:  stays + modify
DETAILS:
  - Keep: PiChatBootConfig, PiChatPiece, PiChatFlow, PiChatEffect, PiChatConnection
  - Keep: PiChatProcessorContext, PiServiceInterface, PiPromptOptions, PiPromptResult
  - Keep: PiChatEvent, PiChatEventType (16 streaming events)
  - Keep: ParsedPiChatBlueprint (but may merge with shared grammar types)
  - Remove: imports from @vict/runtime (upward dependency violation → use @vict/engine + @vict/grammar)
```

```
CURRENT: pi-service/src/boot-factory.ts
→ v4-B:  (none)
ACTION:  DELETE
REASON:  v4-B eliminates boot factories. Runtime discovers language modules from app.yaml.
```

```
CURRENT: pi-service/src/index.ts
→ v4-B:  @vict/lang-ai/src/index.ts
ACTION:  stays + modify
DETAILS:
  - Remove boot factory exports
  - Remove validator exports (moved to @vict/grammar)
  - Remove parser exports (moved to @vict/grammar)
  - Keep: grammar, service, store, types exports
```

```
CURRENT: pi-service/grammar.yaml
→ v4-B:  @vict/lang-ai/grammar.yaml
ACTION:  stays + modify
DETAILS:
  - Add: contracts section, behaviors section, guide section per v4-B grammar.yaml format
  - Keep: chat-input, agent, chat-store, session-control types
```

```
CURRENT: pi-service/serve.ts
→ v4-B:  (none — @vict/runtime)
ACTION:  DELETE
REASON:  Standalone serve scripts move to @vict/runtime CLI
```

```
CURRENT: pi-service/demos/01-mock.ts through 05-runtime-boot.ts
→ v4-B:  (none)
ACTION:  DELETE
REASON:  Demo files — not part of the package. Can be recreated as examples/ if needed.
```

```
CURRENT: pi-service/pi-chat.yaml
→ v4-B:  (none)
ACTION:  DELETE
REASON:  Sample blueprint — belongs in an app directory, not the language module package
```

---

### Destination: @vict/lang-space (was layout)

Processing + Context for spatial layout. Owns: layout engine, renderer, layout-specific validation.

```
CURRENT: layout/src/grammar.ts
→ v4-B:  @vict/lang-space/src/module.ts
ACTION:  stays + modify (rename)
DETAILS:
  - LayoutGrammar → LanguageModule implementation
  - processNode stays passthrough (layout types don't flow data)
  - Keep: screens management, piece pool for cross-reference
```

```
CURRENT: layout/src/validators.ts
→ v4-B:  @vict/lang-space/src/validators.ts
ACTION:  stays + modify
DETAILS:
  - Keep: validateLayoutBlueprint() — layout-specific structural validation
  - Keep: validateEdge/validateGraph (always pass — layout has no engine edges)
  - Move generic validation to @vict/grammar
```

```
CURRENT: layout/src/parser.ts
→ v4-B:  @vict/lang-space/src/parser.ts
ACTION:  stays as-is
DETAILS: Layout YAML format is unique (screens/containers/areas/overlays), not shared with other grammars.
         Keeps its own parser. Only the generic grammar.yaml parsing moves to @vict/grammar.
```

```
CURRENT: layout/src/renderer.ts
→ v4-B:  @vict/lang-space/src/renderer.ts
ACTION:  stays as-is
```

```
CURRENT: layout/src/layout-engine.ts
→ v4-B:  @vict/lang-space/src/layout-engine.ts
ACTION:  stays as-is
```

```
CURRENT: layout/src/types.ts
→ v4-B:  @vict/lang-space/src/types.ts
ACTION:  stays + modify
DETAILS:
  - Keep: all layout types (Screen, LayoutContainer, LayoutArea, etc.)
  - Keep: Renderable types, Resolved types, LayoutState
  - Remove: LayoutEntry, LayoutEntryConfig (boot factory types — deleted)
  - Remove: ParsedLayoutBlueprint (may move to grammar types)
```

```
CURRENT: layout/src/boot-factory.ts
→ v4-B:  (none)
ACTION:  DELETE
REASON:  v4-B eliminates boot factories. Runtime discovers language modules from app.yaml.
```

```
CURRENT: layout/src/index.ts
→ v4-B:  @vict/lang-space/src/index.ts
ACTION:  stays + modify
DETAILS:
  - Remove boot factory exports
  - Keep: grammar, parser, validators, renderer, layout-engine, types exports
```

```
CURRENT: layout/grammar.yaml
→ v4-B:  @vict/lang-space/grammar.yaml
ACTION:  stays + modify
DETAILS:
  - Add: guide section per v4-B format
  - Keep: container, area, overlay types
```

---

### Destination: @vict/runtime (absorbs gateway)

Boot + Merge + HTTP. Owns: boot lifecycle, language module loading, combined validator/processor/editor, HTTP server, CLI.

```
CURRENT: runtime/src/runtime.ts
→ v4-B:  @vict/runtime/src/boot.ts
ACTION:  stays + modify (rename)
DETAILS:
  - boot() stays as single-language boot
  - Remove preBoot/boot lifecycle duplication — simplified to: register → load → boot
  - Add: language module discovery from app.yaml (read app.yaml, load declared modules)
  - Remove: dependency on checkParser (grammar handles parsing)
```

```
CURRENT: runtime/src/multi-runtime.ts
→ v4-B:  @vict/runtime/src/multi-boot.ts
ACTION:  stays + modify (rename)
DETAILS:
  - bootMulti() stays as multi-language boot
  - Extract type merging logic → @vict/grammar/src/boot/type-merger.ts
  - Keep: grammar entry collection, merged graph loading, post-boot initialization
  - Simplify: no more GrammarEntry with factory functions — runtime discovers modules
```

```
CURRENT: runtime/src/combined-grammar.ts
→ v4-B:  @vict/runtime/src/combined-validator.ts + combined-processor.ts + combined-editor.ts
ACTION:  stays + modify (split into 3)
DETAILS:
  - CombinedGrammar → split into 3 dispatchers matching engine's 3 plugs
  - combined-validator.ts: routes validateEdge/validateGraph to owning grammar (via @vict/grammar)
  - combined-processor.ts: routes processNode to owning language module
  - combined-editor.ts: routes edit validation to grammar
  - Keep: type ownership map, cross-connection routing
```

```
CURRENT: runtime/src/app-parser.ts
→ v4-B:  @vict/grammar/src/parsing/app-parser.ts
ACTION:  move to @vict/grammar + modify
DETAILS: YAML parsing belongs in the grammar package. Runtime calls grammar's parser.
```

```
CURRENT: runtime/src/types.ts
→ v4-B:  @vict/runtime/src/types.ts
ACTION:  stays + modify
DETAILS:
  - Keep: BootConfig, MultiBootConfig, ExecutionResult, InspectionResult
  - Keep: AppInstance, MultiAppInstance (modify to match v4-B API: inject, read, edit, test, events, inspect)
  - Add: HttpOptions, HttpInstance types (from gateway)
  - Remove: ParsedBlueprintData re-export (now in @vict/grammar)
```

```
CURRENT: runtime/src/index.ts
→ v4-B:  @vict/runtime/src/index.ts
ACTION:  stays + modify
DETAILS: Add HTTP exports (serve, CLI), remove app-parser re-export (moved to grammar)
```

```
CURRENT: gateway/src/gateway.ts
→ v4-B:  @vict/runtime/src/http.ts
ACTION:  move to @vict/runtime + modify (rename)
DETAILS:
  - serve() → HTTP server creation
  - Add new endpoints per v4-B spec:
    - GET /grammar (merged grammar from all languages)
    - GET /state (live pieces, stores, events)
    - GET /trace/:id (follow graph from piece)
    - POST /edit (incremental graph changes)
    - POST /test/:id (piece isolation test)
    - GET /graph (current live graph as YAML)
  - Keep: GET /event-log, DELETE /event-log, POST /execute, POST /check
  - Remove: GET /describe (replaced by /grammar), GET /inspect (replaced by /state)
```

```
CURRENT: gateway/src/types.ts
→ v4-B:  @vict/runtime/src/types.ts
ACTION:  move to @vict/runtime + modify (merged into runtime types)
DETAILS:
  - Servable interface → merged into AppInstance
  - GatewayOptions → HttpOptions
  - GatewayInstance → HttpInstance
```

```
CURRENT: gateway/src/cli.ts
→ v4-B:  @vict/runtime/src/cli.ts
ACTION:  move to @vict/runtime + modify
DETAILS:
  - Convention-based discovery stays
  - Simplify: read app.yaml → boot → serve
  - Command: `npx vict ./my-app --port 4321`
  - Remove app-flow-specific imports — runtime discovers modules from app.yaml
```

```
CURRENT: gateway/src/index.ts
→ v4-B:  (none — absorbed into runtime index)
ACTION:  DELETE
REASON:  Gateway package absorbed into runtime. Exports go through runtime's index.
```

```
CURRENT: (new)
→ v4-B:  @vict/runtime/src/app-instance.ts
ACTION:  NEW
DETAILS: AppInstance / MultiAppInstance implementation — the public App API
```

---

### Destination: @vict/agent (NEW)

Briefing. Reads grammar.yaml from language modules, queries live state, merges them, serves result.

```
CURRENT: (new)
→ v4-B:  @vict/agent/src/briefing.ts
ACTION:  NEW
DETAILS:
  - brief(grammars, liveState?) → Briefing
  - mergeTypes(), mergeContracts(), mergeBehaviors(), mergeConnections(), mergeGuide()
  - No derivation engine — reads grammar.yaml and live state, merges, returns
```

```
CURRENT: (new)
→ v4-B:  @vict/agent/src/trace.ts
ACTION:  NEW
DETAILS:
  - trace(engine, pieceId) → TraceResult
  - Follows graph from any piece: receivesFrom, flowsTo, contains, containedBy, storeState
```

```
CURRENT: (new)
→ v4-B:  @vict/agent/src/protocols.ts
ACTION:  NEW
DETAILS:
  - Interaction patterns: build, debug, iterate, onboard
  - Static protocol definitions (step lists)
```

```
CURRENT: (new)
→ v4-B:  @vict/agent/src/types.ts
ACTION:  NEW
DETAILS: Briefing, TraceResult, Protocol types
```

```
CURRENT: (new)
→ v4-B:  @vict/agent/src/index.ts
ACTION:  NEW
DETAILS: Public API
```

---

### Non-package files

```
CURRENT: ara-studio/* (app directory)
→ v4-B:  stays as-is (it's an app, not a package)
ACTION:  stays as-is
DETAILS:
  - app.yaml, blueprint.yaml, layout.yaml stay
  - handlers/, src/, tests/ stay
  - Will need updating to match new grammar.yaml format and type renames
  - But structurally it's an app — not part of the framework migration
```

```
CURRENT: engine/tests/*.test.ts, app-flow/tests/*.test.ts, pi-service/tests/*.test.ts,
         layout/tests/*.test.ts, runtime/tests/*.test.ts, gateway/tests/*.test.ts
→ v4-B:  stays in respective packages
ACTION:  stays + modify
DETAILS:
  - All test files stay in their package
  - Tests for files that move will need import path updates
  - Tests for deleted files (boot factories, validators in pi-service) get rewritten
  - New tests needed for: new processors (fan, gate, join), behaviors, live editing,
    delivery modes, agent briefing
```

---

## 3. Scaffold — v4-B File Listing

### @vict/engine

| Status | File |
|---|---|
| [EXISTS] | src/composition.ts |
| [EXISTS] | src/edge.ts — modify (live editing) |
| [EXISTS] | src/engine.ts — modify (3 plugs, live editing, test) |
| [EXISTS] | src/grammar-slot.ts — modify (triple plug) |
| [EXISTS] | src/index.ts — modify (new exports) |
| [EXISTS] | src/loader.ts — modify (incremental validation) |
| [EXISTS] | src/node.ts — modify (live editing) |
| [EXISTS] | src/runtime.ts — modify (4 delivery modes) |
| [EXISTS] | src/types.ts — modify (Validator, Processor, Editor, DeliveryMode, TestResult) |
| [EXISTS] | tests/composition.test.ts |
| [EXISTS] | tests/edge.test.ts — modify |
| [EXISTS] | tests/grammar-slot.test.ts — modify |
| [EXISTS] | tests/integration.test.ts — modify |
| [EXISTS] | tests/loader.test.ts — modify |
| [EXISTS] | tests/node.test.ts — modify |
| [EXISTS] | tests/queryability.test.ts — modify |
| [EXISTS] | tests/runtime.test.ts — modify (delivery modes) |
| [EXISTS] | vitest.config.ts |
| [NEW] | src/editor.ts — live editing system |
| [NEW] | tests/editor.test.ts |
| [NEW] | tests/delivery-modes.test.ts — parallel, suspended, collected |

### @vict/grammar (NEW)

| Status | File |
|---|---|
| [NEW] | src/index.ts |
| [NEW] | src/types.ts |
| [MOVE FROM app-flow] | src/validation/types.ts ← app-flow/src/validators.ts |
| [MOVE FROM app-flow] | src/validation/graph.ts ← app-flow/src/validators.ts |
| [MOVE FROM app-flow] | src/structure/piece.ts ← app-flow/src/blueprint-validators.ts |
| [MOVE FROM app-flow] | src/structure/flow.ts ← app-flow/src/blueprint-validators.ts |
| [MOVE FROM app-flow] | src/parsing/grammar-parser.ts ← app-flow/src/parser.ts |
| [MOVE FROM app-flow] | src/parsing/blueprint-parser.ts ← app-flow/src/parser.ts |
| [MOVE FROM runtime] | src/parsing/app-parser.ts ← runtime/src/app-parser.ts |
| [MOVE FROM runtime] | src/boot/type-merger.ts ← runtime/src/multi-runtime.ts (logic) |
| [NEW] | src/boot/boot-data.ts |
| [NEW] | package.json |
| [NEW] | vitest.config.ts |
| [NEW] | tests/validation-types.test.ts |
| [NEW] | tests/validation-graph.test.ts |
| [NEW] | tests/structure-piece.test.ts |
| [NEW] | tests/structure-flow.test.ts |
| [NEW] | tests/grammar-parser.test.ts ← app-flow/tests/grammar-parse.test.ts |
| [NEW] | tests/blueprint-parser.test.ts ← app-flow/tests/blueprint-parse.test.ts + module-parse.test.ts |
| [NEW] | tests/app-parser.test.ts ← runtime/tests/app-parser.test.ts |
| [NEW] | tests/type-merger.test.ts |

### @vict/lang-app (was app-flow)

| Status | File |
|---|---|
| [EXISTS] | grammar.yaml — modify (type renames, new types, contracts, behaviors, guide) |
| [EXISTS] | src/index.ts — modify |
| [MOVE FROM app-flow] | src/module.ts ← app-flow/src/grammar.ts — modify |
| [MOVE FROM app-flow] | src/processors/source.ts ← app-flow/src/processors/input.ts — modify |
| [EXISTS] | src/processors/function.ts — modify (behaviors, contracts, error paths) |
| [MOVE FROM app-flow] | src/processors/sink.ts ← app-flow/src/processors/output.ts — modify |
| [MOVE FROM app-flow] | src/processors/store.ts ← app-flow/src/processors/data.ts — modify |
| [EXISTS] | src/processors/external.ts |
| [MOVE FROM app-flow] | src/state.ts ← app-flow/src/data-layer.ts — modify (rename) |
| [EXISTS] | src/handler-registry.ts |
| [EXISTS] | src/effects.ts |
| [EXISTS] | src/params.ts |
| [EXISTS] | src/types.ts — modify |
| [NEW] | src/processors/fan.ts |
| [NEW] | src/processors/gate.ts |
| [NEW] | src/processors/join.ts |
| [NEW] | src/behaviors.ts |
| [DELETE] | src/boot-factory.ts |
| [DELETE] | src/parser.ts → @vict/grammar |
| [DELETE] | src/blueprint-validators.ts → @vict/grammar |
| [DELETE] | src/validators.ts → @vict/grammar |
| [EXISTS] | tests/grammar.test.ts → module.test.ts — modify |
| [MOVE FROM app-flow] | tests/source.test.ts ← tests/validators.test.ts — modify |
| [EXISTS] | tests/full-stack.test.ts — modify |
| [EXISTS] | tests/effects.test.ts |
| [EXISTS] | tests/handler-registry.test.ts |
| [EXISTS] | tests/params.test.ts |
| [NEW] | tests/function.test.ts (contract enforcement, error paths, behaviors) |
| [NEW] | tests/store.test.ts ← data-layer.test.ts — modify |
| [NEW] | tests/fan.test.ts |
| [NEW] | tests/gate.test.ts |
| [NEW] | tests/join.test.ts |
| [NEW] | tests/behaviors.test.ts |
| [DELETE] | tests/blueprint-parse.test.ts → @vict/grammar |
| [DELETE] | tests/blueprint-validators.test.ts → @vict/grammar |
| [DELETE] | tests/grammar-parse.test.ts → @vict/grammar |
| [DELETE] | tests/module-parse.test.ts → @vict/grammar |
| [DELETE] | tests/parser-integration.test.ts → @vict/grammar |
| [DELETE] | tests/validators.test.ts → @vict/grammar |

### @vict/lang-ai (was pi-service)

| Status | File |
|---|---|
| [EXISTS] | grammar.yaml — modify (add contracts, behaviors, guide) |
| [MOVE FROM pi-service] | src/module.ts ← pi-service/src/grammar.ts — modify |
| [EXISTS] | src/processors/chat-input.ts |
| [EXISTS] | src/processors/agent.ts |
| [EXISTS] | src/processors/chat-store.ts |
| [EXISTS] | src/processors/session-control.ts |
| [EXISTS] | src/service.ts |
| [EXISTS] | src/chat-store.ts |
| [EXISTS] | src/types.ts — modify (remove upward dependency) |
| [EXISTS] | src/index.ts — modify |
| [EXISTS] | tests/pi-service.test.ts |
| [EXISTS] | tests/gateway-integration.test.ts — modify |
| [EXISTS] | vitest.config.ts |
| [DELETE] | src/validators.ts → @vict/grammar |
| [DELETE] | src/parser.ts → @vict/grammar |
| [DELETE] | src/boot-factory.ts |
| [DELETE] | serve.ts → @vict/runtime |
| [DELETE] | demos/* |
| [DELETE] | pi-chat.yaml |

### @vict/lang-space (was layout)

| Status | File |
|---|---|
| [EXISTS] | grammar.yaml — modify (add guide) |
| [MOVE FROM layout] | src/module.ts ← layout/src/grammar.ts — modify |
| [EXISTS] | src/validators.ts — modify |
| [EXISTS] | src/parser.ts |
| [EXISTS] | src/renderer.ts |
| [EXISTS] | src/layout-engine.ts |
| [EXISTS] | src/types.ts — modify |
| [EXISTS] | src/index.ts — modify |
| [EXISTS] | tests/validators.test.ts |
| [EXISTS] | tests/layout-engine.test.ts |
| [EXISTS] | tests/grammar.test.ts → module.test.ts — modify |
| [EXISTS] | tests/renderer.test.ts |
| [EXISTS] | tests/parser.test.ts |
| [EXISTS] | tests/boot-factory.test.ts → DELETE or rewrite |
| [EXISTS] | tests/demo.test.ts |
| [EXISTS] | vitest.config.ts |
| [DELETE] | src/boot-factory.ts |

### @vict/runtime (absorbs gateway)

| Status | File |
|---|---|
| [MOVE FROM runtime] | src/boot.ts ← runtime/src/runtime.ts — modify |
| [MOVE FROM runtime] | src/multi-boot.ts ← runtime/src/multi-runtime.ts — modify |
| [EXISTS] | src/combined-grammar.ts → split into combined-validator.ts, combined-processor.ts, combined-editor.ts |
| [MOVE FROM gateway] | src/http.ts ← gateway/src/gateway.ts — modify (new endpoints) |
| [MOVE FROM gateway] | src/cli.ts ← gateway/src/cli.ts — modify |
| [EXISTS] | src/types.ts — modify (merge gateway types) |
| [EXISTS] | src/index.ts — modify |
| [NEW] | src/combined-validator.ts ← combined-grammar.ts |
| [NEW] | src/combined-processor.ts ← combined-grammar.ts |
| [NEW] | src/combined-editor.ts ← combined-grammar.ts |
| [NEW] | src/app-instance.ts |
| [DELETE] | src/app-parser.ts → @vict/grammar |
| [EXISTS] | tests/runtime.test.ts → boot.test.ts — modify |
| [EXISTS] | tests/multi-runtime.test.ts → multi-boot.test.ts — modify |
| [EXISTS] | tests/combined-grammar.test.ts → split into combined-validator/processor/editor tests |
| [EXISTS] | tests/app-parser.test.ts → @vict/grammar |
| [EXISTS] | tests/queryability.test.ts — modify |
| [NEW] | tests/http.test.ts ← gateway/tests/gateway.test.ts — modify |
| [NEW] | tests/combined-validator.test.ts |
| [NEW] | tests/combined-processor.test.ts |
| [NEW] | tests/combined-editor.test.ts |
| [EXISTS] | vitest.config.ts |

### @vict/agent (NEW)

| Status | File |
|---|---|
| [NEW] | src/briefing.ts |
| [NEW] | src/trace.ts |
| [NEW] | src/protocols.ts |
| [NEW] | src/types.ts |
| [NEW] | src/index.ts |
| [NEW] | package.json |
| [NEW] | vitest.config.ts |
| [NEW] | tests/briefing.test.ts |
| [NEW] | tests/trace.test.ts |
| [NEW] | tests/protocols.test.ts |

### Gateway package (deleted entirely)

| Status | File |
|---|---|
| [DELETE] | gateway/src/gateway.ts → @vict/runtime/src/http.ts |
| [DELETE] | gateway/src/types.ts → merged into @vict/runtime/src/types.ts |
| [DELETE] | gateway/src/cli.ts → @vict/runtime/src/cli.ts |
| [DELETE] | gateway/src/index.ts → absorbed |
| [DELETE] | gateway/tests/gateway.test.ts → @vict/runtime/tests/http.test.ts |
| [DELETE] | gateway/vitest.config.ts → absorbed |

---

## 4. Verification Summary

### Test Counts (Current)

| Package | Tests | Pass | Fail |
|---|---|---|---|
| engine | 91 | 91 | 0 |
| app-flow | 105 | 105 | 0 |
| pi-service | 36 | 36 | 0 |
| layout | 64 | 64 | 0 |
| runtime | 40 | 40 | 1 test file (multi-runtime.test.ts) fails to load — missing `../../cli/src/index.js` |
| gateway | 9 | 9 | 0 |
| **Total** | **345** | **345** | **1 file load failure** |

### Known Failure

`runtime/tests/multi-runtime.test.ts` line 4 imports from `../../cli/src/index.js` — but the `cli/` package does not exist in the project. This is a pre-existing issue, not related to the migration.

### File Count Verification

| Category | Count |
|---|---|
| Source files (.ts in src/) | 55 |
| Test files (.test.ts) | 29 |
| Config files (vitest.config.ts, etc.) | 6 |
| App files (ara-studio) | 12 |
| Demo files (pi-service/demos) | 5 |
| Total .ts files (excl. node_modules, dist, .svelte-kit) | 116 |

### Dependency Graph (Current)

```
engine       → (nothing)
app-flow     → @vict/engine, js-yaml
pi-service   → @vict/engine, @vict/runtime (UPWARD!), js-yaml, @earendil/pi-coding-agent
              devDep: @vict/gateway
layout       → @vict/engine, js-yaml
              devDep: @types/js-yaml
runtime      → @vict/engine, js-yaml
              devDep: @vict/app-flow
gateway      → @vict/runtime
              devDep: @vict/app-flow
```

### Files Accounted For

Every .ts file in the project has been mapped above. Specifically:

**engine/** (9 src + 8 tests + 1 config = 18 files) ✅
**app-flow/** (15 src + 12 tests + 1 config = 28 files) ✅
**pi-service/** (13 src + 5 demos + 1 serve + 1 test config + 2 tests = 22 files) ✅
**layout/** (8 src + 7 tests + 1 config = 16 files) ✅
**runtime/** (6 src + 5 tests + 1 config = 12 files) ✅
**gateway/** (4 src + 1 test = 5 files) ✅
**ara-studio/** (12 files) ✅ — out of scope (app, not framework)

---

## 5. Key Migration Risks

1. **Breaking change: GrammarDefinition split into 3 plugs** — Every grammar (app-flow, pi-service, layout) and CombinedGrammar must be rewritten to implement Validator, Processor, and Editor separately.

2. **Breaking change: Type renames** — `input→source`, `output→sink`, `data→store`. Every blueprint.yaml, test, and reference must be updated.

3. **New package: @vict/grammar** — Validation and parsing logic extracted from app-flow, pi-service, runtime. Creates shared dependency. Must ensure no circular deps.

4. **pi-service upward dependency** — Currently imports from `@vict/runtime` (boot-factory uses `ParsedBlueprintData`). Must be broken. pi-service should only depend on engine + grammar.

5. **Gateway absorption** — Gateway package disappears. HTTP routing moves into runtime. Must migrate all gateway tests.

6. **Boot factory elimination** — `createAppFlowEntry()`, `createPiServiceEntry()`, `createLayoutEntry()` all deleted. Runtime boots from app.yaml directly. This is the biggest behavioral change.

7. **Delivery modes** — Engine gains parallel, suspended, collected delivery. Current sequential-only Runtime must be extended without breaking existing behavior.

8. **Test count target** — Current 345 tests must remain passing (or be intentionally replaced). Tests for deleted files move to @vict/grammar. Tests for new features add to the count.
