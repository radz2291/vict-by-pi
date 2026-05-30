# Vict Principles

## The Root

**The engine delivers. The grammar validates. The language processes. The app declares.**

Four distinct responsibilities. No two can merge without losing something.

- Merge engine and language — you get a monolith.
- Merge grammar and app — you lose reuse.
- Merge engine and app — you get spaghetti.
- Merge language and language — you get coupling.

Every decision traces back to this split. If unsure where something belongs, ask: *who delivers this, who validates it, who processes it, who declared it?*


---

## The Rules

### Dependencies

**1. Dependencies flow downward. App → Language → Grammar → Engine. Nothing depends upward.**
> Engine has zero dependencies. Grammar depends only on engine. Languages depend on engine and grammar. Runtime depends on engine and grammar.

**2. Knowledge flows downward. The engine knows nothing. The grammar knows its types. The language knows its domain. The app knows everything.**
> Engine stores `edge.scope` as an opaque string. Grammar interprets scope as flow boundary. App declares which flow each connection belongs to.

### Engine

**3. The engine has zero opinions about types. No `if (node.type === ...)`. No domain knowledge.**
> `runtime.ts` passes every node to the grammar's `processNode()` without inspecting its type. The engine delivers in four modes but doesn't know what fan, gate, or join are.

**4. The engine defines contracts. Everything else implements them.**
> `Validator`, `Processor`, `Editor` — defined in engine types. Languages implement them. Changing these interfaces is seismic.

**5. Loading is atomic. A failed load leaves nothing behind.**
> `loader.ts` calls `clear()` on every validation failure. No partial state. No half-built graphs.

**6. Live edits are atomic. A failed edit leaves nothing behind.**
> The editor validates the entire batch before applying. If anything fails, nothing changes. The running graph is untouched.

### Grammar

**7. The grammar owns its YAML format. Parsing lives in the grammar package.**
> `js-yaml` is a dependency of grammar, not engine. The engine receives pre-parsed objects, never raw YAML.

**8. The grammar owns validation. Language modules own processing. These are separate.**
> Grammar checks "can these types connect?" Language checks "did this handler keep its promise?" Different questions, different owners.

**9. Grammars don't know about each other. Cross-language connections are declared by the app, routed by the runtime.**
> Neither `@vict/lang-app` nor `@vict/lang-ai` imports the other.

### Language

**10. Processors receive context, never reach for globals.**
> All processors take a `ctx` parameter. None import from their language module class. The context is their world.

**11. Handlers are plain async functions. Signature: `(payload, context) => result`.**
> The language module never inspects handler internals. It validates the output against the declared contract.

**12. Handler output must match the declared contract. If a piece declares output: `charge-result`, the handler must return a `charge-result` shape.**
> Enforcement happens in the language module's processor. Every handler call is wrapped in a contract check. Violations throw.

**13. One verb per behavior. If a behavior needs multiple steps, composition, or state — it's a handler.**
> Behaviors are pre-registered handlers for common operations. They are not a DSL. The boundary is fixed.

### Structure

**14. Error paths are graph-visible. Every piece has an implicit error output. Wire it with `error: true` or the flow stops on failure.**
> "Charge → receipt on success, charge → alert on failure" is visible in the blueprint. Not hidden in try/catch.

**15. Stores are cross-scope. Connections stay within the active flow, but stores feed functions across flow boundaries.**
> State is global. Processing is scoped. This is intentional.

**16. The runtime is language-agnostic. It operates through contracts, not language-specific code.**
> `boot()` and the HTTP server have zero language-specific imports. A new language boots without runtime changes.

**17. Events flow upward. Data flows down, results flow up.**
> Language modules emit events. Runtime collects. HTTP serves. No language knows who's listening.

**18. The graph represents the full execution story.** Loops (fan), parallelism (fan + join), waiting (gate), error paths (error wires), and branching (conditions on wires) are all visible. If something important happens that the graph can't show, the graph has a gap.

### Editing

**19. Incremental changes preserve state.** Adding, removing, or modifying pieces and wires does not clear stores, cancel pending gates, or reset join collections.

**20. Testing is isolated.** `POST /test/{id}` runs one processor with no side effects. No stores written. No events emitted. No downstream processing. Pure evaluation.

**21. The graph is round-trippable.** `GET /graph` returns the live graph in the same format the agent writes. `POST /edit` applies changes. The cycle is: read → modify → test → commit.


---

## The Governance Test

**"Does this code know something from a layer above it?"**

| Concern | Correct home |
|---|---|
| Store a raw node | `@vict/engine` |
| Deliver in parallel / suspended / collected | `@vict/engine` |
| Check if a type is real | `@vict/grammar` |
| Check if two types can connect | `@vict/grammar` |
| Check if contracts are compatible | `@vict/grammar` |
| Define what a contract looks like | `@vict/grammar` |
| Validate flow structure | `@vict/grammar` |
| Parse YAML | `@vict/grammar` |
| Process a node when activated | `@vict/lang-*` |
| Run a built-in behavior | `@vict/lang-*` |
| Enforce handler output contract | `@vict/lang-*` |
| Handle an error (route to error wire) | `@vict/lang-*` |
| Run auth before processing | `@vict/lang-*` |
| Cache a result | `@vict/lang-*` |
| Store data between activations | `@vict/lang-*` |
| Boot the app | `@vict/runtime` |
| Merge multiple languages | `@vict/runtime` |
| Serve HTTP | `@vict/runtime` |
| Accept incremental edits | `@vict/runtime` (delegates validation to grammar) |
| Test a piece in isolation | `@vict/runtime` (delegates processing to language) |
| Brief an agent | `@vict/agent` |
| Translate framework output for AI consumers | `@vict/agent` |
| Translate framework output for human UI | `@vict/kit-svelte` |
| Boot a frontend app with layout + data flows | `@vict/kit-svelte` |
| Render a resolved layout tree as UI | `@vict/kit-svelte` |


---

## The Honest Amendments

The model is a compass, not a prison. Four places where reality requires bending it:

### Amendment 1: Contract shape checking lives in the grammar

Contract shape validation checks field-level compatibility — "does the source output have all required fields the target input expects?" This is structural, not semantic. But it is a broader mandate than pure type-level adjacency. The grammar checks shapes, not just types.

**Why it bends:** Without shape checking, the framework can't catch data mismatches at validation time. With it, the grammar knows about fields, not just types. The trade-off is worth it: the grammar validates structure, the language enforces behavior.

### Amendment 2: Engine gains delivery primitives

The engine provides four delivery modes. This makes it slightly less dumb — it has opinions about HOW to deliver, not WHAT it delivers.

**Why it bends:** Without delivery primitives, loops, parallelism, and waiting can't be represented in the graph. They'd be buried in handler code. The engine gains a small opinion about delivery mechanics so the graph can represent the full execution story.

### Amendment 3: Engine gains live editing and testing

The engine supports addNode, removeNode, addEdge, removeEdge, and test. This means the engine holds mutable state that changes after loading.

**Why it bends:** Without live editing, every change requires a full reload. State is lost. The edit-observe cycle is slow. The engine gains mutation capabilities so the graph can evolve without dying.

### Amendment 4: Handler output is enforced at runtime

Handler signatures declared in grammar.yaml are enforced by language module processors at runtime. This means the language module inspects handler output, not just delegates to it.

**Why it bends:** Without enforcement, declared contracts are just documentation that goes stale. With enforcement, the promise is honest and testable. The cost is one shape check per handler call.


---

## The Edge

Adapters translate framework output for a specific audience. The engine, grammar, languages, and runtime form the execution path. Adapters sit outside it — they observe, query, subscribe, and render, but they are not part of the delivery loop.

### What adapters ARE

An adapter is any package where:
- The framework works correctly without it installed
- It reads from framework APIs (HTTP, grammar.yaml, public types) but is never read BY the framework
- It targets a specific audience or technology (AI agents, human users, external APIs, testing harnesses)

Examples: `@vict/agent` (AI agents), `@vict/kit-svelte` (human users via SvelteKit), a future `@vict/adapter-api-gateway` (external services), a future `@vict/kit-react` (human users via React).

### The Rules

**22. Adapters depend on framework packages. Framework packages never depend on adapters.**
> An adapter can depend on any combination of engine, grammar, lang-*, and runtime. No framework package may import from an adapter. The dependency arrow always points inward.

**23. Adapters don't implement engine contracts.**
> The Validator/Processor/Editor contracts are for language modules. Adapters consume the output of those contracts — they read grammar.yaml, query live state, subscribe to events, call execute/inject — but they never plug into the engine's processing pipeline.

**24. Adapters don't create types the framework must understand.**
> An adapter defines its own types for its own use (configs, props, state). These types must never appear in engine, grammar, runtime, or any lang-*. If the framework needs to know about a type, it doesn't belong in an adapter.

**25. Adapters may depend on other adapters, but only downward.**
> A desktop adapter can wrap a UI adapter. A testing adapter can use any adapter's public API. But if adapter A depends on adapter B, B must not depend on A. Same rule as everywhere else — no circular dependencies.

**26. Adapters may cache, transform, and buffer — but the framework is the source of truth.**
> An adapter can maintain local state (a UI component tree, a cached briefing, a buffered event stream). But when the adapter's state disagrees with the framework, the framework wins. Adapters re-synchronize on demand.

### What this means in practice

- An adapter can be added or removed without changing any framework code.
- Two adapters can coexist without knowing about each other (agent and kit-svelte run side by side).
- A new adapter needs only: pick which framework packages to depend on, pick an audience, read the public APIs.
- Adapters are optional. The framework runs without them.

---

## The Renames

Three type names changed to eliminate name collisions and clarify intent:

| Old name | New name | Why |
|---|---|---|
| `input` | `source` | "input" means "a function's input" in general programming. "source" says what it does: signal enters the graph here. |
| `output` | `sink` | "output" means "a function's output" in general programming. "sink" says what it does: signal exits the graph here. |
| `data` | `store` | "data" collides with "data flowing through the graph" (signal), "data in a contract" (shape), and "data returned by a handler" (result). "store" says what it does: holds state. |

The renames are surface-level. The behavior of each type is unchanged. Only the names.
