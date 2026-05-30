# Language Standard

**Version:** 1.0
**Updated:** 2026-05-29

The canonical reference for auditing existing languages and scaffolding new ones. Derived from the language creation guide (11), evaluation methodology (12), playbook creation guide (13), Phase 17 evaluation results, and comparative analysis of all four production languages (lang-app, lang-ai, lang-space, lang-supabase).

**grammar.yaml is the contract.** Most items below are verifiable by reading grammar.yaml, its playbooks, and the HTTP surface. Items marked with ⚠️ require source code inspection or live testing — these are implementation-verification items, not surface-verifiable items.

---

## Mandatory

Language is incomplete without these. Failing any = not shippable.

### M1. grammar.yaml parses without errors

`name` and `types` sections exist and parse cleanly via `parseGrammar()`. The language loads via `vict language-validate --yaml "$(cat grammar.yaml)"`.

**Justification:** Without parsing, nothing works. This is the minimum viable grammar.

### M2. Every type has a name and description

Each entry in `types` has:
- `name` — unique within this language, lowercase-hyphenated
- `description` — one-sentence explanation of what the type does, visible via `vict language <id>`

**Justification:** Agents discover types through descriptions. An empty description is a blind spot. Verified in eval: agents rely on descriptions to decide which type to use.

### M3. Every type has connectsTo

`connectsTo` lists which types this one can send data to. Empty array `[]` is valid only for terminal types (sinks, leaf nodes that intentionally produce no downstream delivery).

**Justification:** Without connectsTo, the validator cannot check graph validity and agents cannot reason about wiring. Eval showed this is the first thing agents check.

### M4. Every type has a corresponding processor

Each type in grammar.yaml maps to a file in `src/processors/` and a case in grammar.ts's switch statement. Verified by booting the language and executing a piece of each type.

**Justification:** A type without a processor silently passes through — the piece does nothing. This is the most common wiring mistake.

### M5. id in grammar.ts matches name in grammar.yaml ⚠️

The grammar class's `id` field must exactly match the `name` field in grammar.yaml. ⚠️ Requires reading `grammar.ts` — not verifiable from grammar.yaml alone.

**Justification:** Mismatch causes type ownership errors in multi-language apps. Silent, hard to debug.

### M6. validConnections derived from grammar.yaml ⚠️

The grammar class's `validConnections` must be derived from the parsed grammar data, not hardcoded. ⚠️ Requires reading `grammar.ts` — not verifiable from grammar.yaml alone.

**Justification:** Hardcoded connections drift from grammar.yaml over time. The grammar is the contract.

### M7. Processors handle missing piece data ⚠️

Every processor handles `ctx.pieces.get(node.id)` returning undefined by returning `{ result: payload, targets: [] }`. ⚠️ Requires reading processor source — not verifiable from grammar.yaml alone.

**Justification:** Live editing creates engine nodes before piece data syncs. Without this handler, the processor crashes.

### M8. Dependencies are engine + grammar only

`package.json` depends only on `@vict/engine` and `@vict/grammar`. No imports from runtime. No imports from other language modules.

**Justification:** This is the architectural invariant. Violations create coupling that prevents independent evolution.

### M9. Factory exports createLanguage

The module exports a `createLanguage()` function matching the `LanguageFactory` interface. The runtime discovers and calls this function.

**Justification:** Without the factory, the runtime CLI cannot boot the language. Convention-based discovery depends on this exact export name.

### M10. Minimum 5 tests per type

Each type has at least: happy path, error path, missing piece, and two edge cases. Suite passes cleanly.

**Justification:** Below this threshold, processors have undetected bugs. Phase 17 evaluation found bugs in production code that had insufficient test coverage (count always 0, contract mismatches).

---

## Expected

Language is impaired without these. Failing any = degraded agent experience.

### E1. Every type property has a description

Each property in a type's `properties` array has a `description` explaining what the field controls and how to set it. Include `type` annotation for non-string properties (`map`, `composition`). Include `values` for constrained options.

**Justification:** Agents set properties by reading descriptions. Properties without descriptions force agents to guess. Eval confirmed this is the second most common agent stumble (after discovery).

### E2. Contracts declared for types that transform data

Named input/output contracts exist for any type whose processor returns a predictable, stable shape. Contracts list fields with `name`, `type`, `required`, and optionally `description`.

**Justification:** Contracts are how agents know what data flows through wires. Without them, agents build downstream pieces that expect wrong shapes. Eval found this is the third most common failure mode.

### E3. Contracts match processor reality ⚠️

Every field in a contract matches what the processor actually returns:
- `type` matches actual output (use `any` when output varies by configuration)
- `required` matches reality (use `required: false` when the field can be null/absent)
- Conditional shape changes (e.g., `single: true` changing data from array to object) are documented in the guide

⚠️ Requires live execution testing — not verifiable from grammar.yaml alone. Verify by running `vict test <id> --payload` and comparing output against declared contract fields.

**Justification:** Inaccurate contracts are worse than no contracts — they mislead. Phase 17 eval found 5 contract mismatches in lang-supabase that all caused agent confusion.

### E4. Guide with at least one procedure

The `guide.procedures` section contains at least one procedure relevant to the language. Each procedure has `steps` (ordered actions) and optionally `pitfalls` (honest gotchas).

**Justification:** Agents follow procedures to build flows. Without any procedure, agents must reverse-engineer the language from types alone. Eval showed this is the difference between a 30-minute build and a 2-hour debugging session.

### E5. Guide rules section

The `guide.rules` section lists behavioral constraints that aren't obvious from types alone. Rules are specific to this language — not generic framework rules.

**Justification:** Rules prevent the most common mistakes. Examples: "delete without filter removes ALL rows" (lang-supabase), "fan outputs must be collected by a join" (lang-app). Without rules, agents learn these by breaking things.

### E6. Error wiring implemented

Processors check for error wires (`edge.properties?.error === true`) and route errors to them when they exist. When no error wire exists, errors either embed in the result or throw — the guide documents which behavior applies.

**Justification:** Error handling is the #1 thing agents get wrong. Phase 17 eval found that error wires not firing was the most severe doc-code disagreement. The guide must state explicitly what happens with and without error wires.

### E7. Error signal contract

If the language uses error wires, a contract named `error-signal` (or equivalent) documents the shape: `pieceId`, `error`, `payload`, `timestamp` at minimum. This can be a formal contract in the `contracts` section or documented in guide rules — as long as agents can discover the shape.

**Justification:** Error handlers need to know what they're receiving. Without the contract, agents build handlers that destructure wrong fields.

**Note on practice:** lang-supabase documents the error signal shape in guide rules and edge-properties rather than as a formal contract. lang-app has a formal `error-signal` contract. Both approaches work — the requirement is discoverability, not format.

### E8. edge-properties documented

The `guide.edge-properties` section documents every edge property the language uses (`error`, `on`, `carries`, etc.) with `type`, `description`, and `example`.

**Justification:** Edge properties control routing behavior. Agents can't discover them from types alone. `on` for event routing and `error` for error paths are the two most critical.

### E9. At least 5 tests per type pass

Beyond M10's minimum, production languages should target 10–20 tests per type covering: handler resolution, behavior execution, contract validation, branch filtering, state interactions, and all declared properties.

**Justification:** Production languages handle more edge cases. lang-app averages 22 tests/type, lang-supabase averages 15 tests/type.

### E10. Playbooks for languages with combinable types

Playbooks exist if the language has types that commonly combine into flows (see per-language rules below). Each playbook has: `name`, `tags`, `when`, `reasoning`, `graph` (pieces + wires), `choices`, and optionally `variants`.

**Justification:** Agents build 3x faster with playbooks than from raw grammar. Phase 17 playbook evaluation confirmed this. Playbooks are the difference between "usable" and "productive."

### E11. Playbook coverage

If playbooks exist, they cover:
- **Per-type:** every type appears in at least one playbook's graph
- **Entry point:** every entry-point type has a playbook showing downstream wiring
- **Error handling:** every type with `sideEffects: full` has an error-handling playbook or variant

**Justification:** Without coverage, agents hit types with no starting point and revert to building from scratch — defeating the purpose of playbooks.

### E12. Cross-language connections declared (if applicable)

If the language is designed to compose with other languages, `cross-connections` are declared in app.yaml (not in grammar.yaml — grammars never reference each other). The guide documents how to wire cross-language flows.

**Justification:** Cross-language composition is the primary use case for multi-language apps. Without declared connections, the engine rejects cross-language wires. Without guide documentation, agents can't discover the `cross-flows:` syntax (Phase 17 GAP A).

### E13. sideEffects declared on types

Each type declares `sideEffects: none`, `sideEffects: internal-only`, or `sideEffects: full`. This tells agents whether a type is safe to test without consequences.

**Justification:** Phase 17 eval found that the `test` endpoint has real side effects for mutations. Without `sideEffects` declarations, agents can't predict safety.

### E14. Guide documents configuration and credentials

If the language connects to an external service, the guide's procedures include:
- How to configure (app.yaml config and/or environment variables)
- Priority order (config > env vars > offline)
- Required vs optional credentials
- What happens without credentials (offline mode? error?)

**Justification:** Phase 17 GAP G — the guide said "use app.yaml config" but the code used env vars. This confusion wastes agent time.

---

## Optional

Missing = minor inconvenience.

### O1. Effects declared

The `effects` section declares pre/wrap/post hooks. Only present if the language supports effect lifecycle phases.

**Justification:** Not all languages need effects. lang-space has none. lang-ai has them for auth/logging. lang-supabase has them for auth/RLS/logging/caching.

### O2. Behaviors declared

The `behaviors` section declares built-in operations that pieces can use instead of custom handlers. Only present if the language has generic operations that apply across many pieces.

**Justification:** Only lang-app has behaviors (map, call, write, route, pick, default, template). Languages focused on a specific domain (lang-supabase, lang-ai) don't need them — their processors handle domain-specific logic directly.

### O3. outputFormat on types

Types that transform data in non-obvious ways include `outputFormat` — a prose description of the output shape, visible to agents.

**Justification:** Helps agents predict output without reading contracts. Only needed when the shape is non-obvious (fan wrapping elements, join collecting results).

### O4. Per-type build procedure in guide

The guide has a dedicated procedure for building with each type, not just a generic "build a flow" procedure.

**Justification:** lang-supabase has 7 procedures (one per type plus cross-language and troubleshooting). This granularity helps agents but isn't required — a single general procedure plus good type descriptions can suffice.

### O5. Troubleshooting procedure in guide

A procedure specifically for resolving common errors, with exact commands.

**Justification:** lang-supabase's `resolve-issues` procedure (PostgREST cache reloads, GRANT statements, bucket creation) saved significant debugging time. Only applicable to languages with external dependencies.

### O6. Integration tests

Tests that exercise 2–3 connected pieces in sequence, verifying data flows correctly across processors.

**Justification:** Catches wiring bugs that unit tests miss. Nice to have but not blocking — per-processor coverage is the minimum.

### O7. Playbook variants

Variants for common modifications of base patterns (e.g., with/without error handling, with/without realtime).

**Justification:** Reduces the number of separate playbooks needed. Without variants, agents modify the base pattern manually — which works but is slower.

---

## Per-Language Rules

Not every standard item applies to every language. These rules determine what's required based on language characteristics.

### Playbook requirement

| Language characteristic | Playbooks required? | Standard tier |
|---|---|---|
| Types combine into common flows (query → transform → output) | **Yes** | Expected (E10) |
| Types wrap an external API with multiple operations | **Yes** | Expected (E10) |
| Simple linear pipeline obvious from grammar types | **No** | Optional |
| Declarative/structural language (no execution flow) | **No** | Not applicable |

**Production examples:**
- lang-app (8 types, many combinations) → **playbooks required**
- lang-supabase (5 types, non-obvious combinations) → **playbooks required**
- lang-ai (4 types, simple pipeline) → **no playbooks**
- lang-space (3 types, declarative) → **no playbooks**

### Cross-language requirement

| Language characteristic | Cross-language docs required? | Standard tier |
|---|---|---|
| Language is designed to compose with others (has no source/sink of its own) | **Yes** | Expected (E12) |
| Language is self-contained (has its own entry and exit points) | **No** | Optional |
| Language is used alone (no other languages needed) | **No** | Not applicable |

**Production examples:**
- lang-supabase (needs source/sink from lang-app) → **cross-language required**
- lang-app (self-contained) → **cross-language optional**
- lang-ai (self-contained pipeline) → **cross-language optional**
- lang-space (standalone layout) → **cross-language not applicable**

### Error wiring requirement

| Language characteristic | Error wiring required? | Standard tier |
|---|---|---|
| Types with `sideEffects: full` (database, API, file operations) | **Yes** | Expected (E6) |
| Types with `sideEffects: none` (pure transforms, routing) | **No** | Optional |
| Types with `sideEffects: internal-only` (state management) | **Optional** | Optional |

**Rationale:** Side-effect-free types rarely produce catchable errors. Types that touch external systems always can fail and need error routing.

### Contract requirement

| Language characteristic | Contracts required? | Standard tier |
|---|---|---|
| Processor returns a predictable, stable shape for all pieces | **Yes** | Expected (E2) |
| Processor returns domain-specific output (varies per piece) | **No** | Optional |
| Processor has conditional shapes based on properties | **Yes, document the conditions** | Expected (E3) |

**Production examples:**
- lang-supabase (query-result, mutation-result, realtime-event, auth-event, storage-result) → **contracts required**
- lang-app (error-signal only — handler output varies) → **minimal contracts**
- lang-ai (no contracts — streaming output varies) → **no contracts**
- lang-space (no contracts — structural, no data flow) → **no contracts**

### Guide requirement

| Language characteristic | Guide required? | Standard tier |
|---|---|---|
| Types with non-obvious properties or interactions | **Yes** | Expected (E4) |
| Language requires external configuration | **Yes** | Expected (E4, E14) |
| Types are self-explanatory from names and descriptions alone | **No** | Optional |

---

## Setup Declaration

The `setup` section in grammar.yaml provides scaffold data — everything a code generator needs to create a complete project skeleton for this language. This is the data source for scaffolding tools; it is NOT read by the engine at runtime.

### Schema

```yaml
grammar:
  name: my-language
  types: [...]

  setup:
    config:
      - key: url
        description: "Service endpoint URL"
        required: true
        env: MY_SERVICE_URL
      - key: key
        description: "API key or access token"
        required: true
        env: MY_SERVICE_KEY
        secret: true

    handlers: true
    # or: handlers: false  (language doesn't use handlers)

    blueprints:
      - description: "Main application flow"
        default: true
      - description: "Error handling flows"

    extra-files:
      - path: "migrations/001_initial.sql"
        description: "Database schema for core tables"
        condition: "when using database features"
      - path: ".env.example"
        description: "Template with required environment variable names"
```

### Field reference

| Field | Type | Required | What it does |
|---|---|---|---|
| `setup` | object | Optional | Container for all scaffold data. Omit entirely if the language needs no scaffolding. |
| `setup.config` | array | Optional | Configuration keys the language accepts. Each entry describes one key. |
| `setup.config[].key` | string | Required | The config key name (used in app.yaml `grammars[].config`) |
| `setup.config[].description` | string | Required | What this config controls and how to set it |
| `setup.config[].required` | boolean | Required | Whether the language fails without this value |
| `setup.config[].env` | string | Optional | Environment variable name used as fallback when config is absent |
| `setup.config[].secret` | boolean | Optional | Whether this value contains a secret (affects .env.example generation) |
| `setup.handlers` | boolean | Optional | Whether this language uses handler files. `true` = scaffold creates `handlers/` directory. `false` or absent = no handlers. |
| `setup.blueprints` | array | Optional | Blueprint files to generate. Each entry describes one file. |
| `setup.blueprints[].description` | string | Required | What this blueprint is for |
| `setup.blueprints[].default` | boolean | Optional | Whether this is the primary blueprint (first one should be default) |
| `setup.extra-files` | array | Optional | Additional files the language needs |
| `setup.extra-files[].path` | string | Required | File path relative to the app directory |
| `setup.extra-files[].description` | string | Required | What this file is for and what it should contain |
| `setup.extra-files[].condition` | string | Optional | When this file is needed (for conditional scaffolding) |

### Production examples

**lang-supabase:**

```yaml
setup:
  config:
    - key: url
      description: "Supabase project URL"
      required: true
      env: SUPABASE_URL
    - key: key
      description: "Supabase anon key (safe for client-side). Use service role key for server-side operations."
      required: true
      env: SUPABASE_ANON_KEY
      secret: true
  handlers: false
  blueprints:
    - description: "Supabase data flows"
      default: true
  extra-files:
    - path: ".env.example"
      description: "SUPABASE_URL and SUPABASE_ANON_KEY"
```

**lang-app:**

```yaml
setup:
  handlers: true
  blueprints:
    - description: "Application flow definitions"
      default: true
  extra-files:
    - path: "handlers/.gitkeep"
      description: "Handler directory (add .ts files matching piece handler properties)"
```

**lang-space:**

```yaml
setup:
  handlers: false
  blueprints:
    - description: "Screen layout definitions"
      default: true
```

**lang-ai:**

```yaml
setup:
  config:
    - key: sessionId
      description: "Pi SDK session identifier"
      required: false
  handlers: false
  blueprints:
    - description: "Chat flow definitions"
      default: true
```

### Verification: setup has enough for a scaffold

A scaffold reading `setup` can generate:
1. **app.yaml** — from config keys, handler flag, blueprint list
2. **.env.example** — from config entries where `secret: true` or where `env` is set
3. **blueprint files** — from blueprints array (empty skeleton with pieces/flows/effects)
4. **handlers/ directory** — if `handlers: true`
5. **extra files** — from extra-files array (touch the file, add description as comment)

If any of these cannot be generated from the setup section, the section is incomplete.

---

## Audit Checklist

Use this to audit any existing language. Every item references the standard tier (M = mandatory, E = expected, O = optional).

### grammar.yaml completeness

| # | Check | Tier | How to verify |
|---|---|---|---|
| 1 | `name` exists, unique across all loaded languages | M1 | `vict language-validate` |
| 2 | `types` exists with at least one type | M1 | `vict language-validate` |
| 3 | Every type has `description` | M2 | `vict language <id>` — scan for empty descriptions |
| 4 | Every type has `connectsTo` | M3 | Read grammar.yaml — only terminals can be `[]` |
| 5 | Every type has `properties` with descriptions | E1 | Read grammar.yaml — check each property has description |
| 6 | Properties with constrained values use `values` | E1 | Read grammar.yaml — check enum-like properties |
| 7 | Properties with non-string types use `type` annotation | E1 | Read grammar.yaml — check map, composition types |
| 8 | `sideEffects` declared on types that interact with external systems | E13 | Read grammar.yaml — check types with I/O |
| 9 | `effects` declared if language supports lifecycle hooks | O1 | Read grammar.yaml |
| 10 | `behaviors` declared if language has built-in operations | O2 | Read grammar.yaml |
| 11 | `setup` declared with config, handlers, blueprints | — | Read grammar.yaml — scaffold data section |

### Contract accuracy

| # | Check | Tier | How to verify |
|---|---|---|---|
| 12 | Contracts exist for types with predictable output shapes | E2 | Read grammar.yaml — does each transforming type have a contract? |
| 13 | Contract field types match processor reality | E3 | Execute each type — compare result shape against contract fields |
| 14 | `required` matches reality (field can actually be absent?) | E3 | Execute with edge cases — check null/missing fields |
| 15 | Conditional shapes documented (e.g., `single: true` changes output) | E3 | Read guide — are shape variations explained? |
| 16 | No contract field that's always empty or always default | E3 | Execute multiple times — check for useless fields |

### Guide quality

| # | Check | Tier | How to verify |
|---|---|---|---|
| 17 | At least one procedure with steps | E4 | Read grammar.yaml guide.procedures |
| 18 | Per-type build procedure (or coverage in general procedure) | O4 | Read grammar.yaml guide.procedures |
| 19 | Cross-language build procedure (if applicable) | E12 | Read grammar.yaml guide.procedures |
| 20 | Configuration and credentials procedure | E14 | Read grammar.yaml guide.procedures |
| 21 | Pitfalls are honest (real gotchas from eval) | E4 | Read pitfalls — do they match known agent stumbles? |
| 22 | Rules are specific (not generic framework rules) | E5 | Read guide.rules — does each rule prevent a specific mistake? |
| 23 | edge-properties documented with examples | E8 | Read grammar.yaml guide.edge-properties |
| 24 | Troubleshooting procedure (for languages with external deps) | O5 | Read grammar.yaml guide.procedures |

### Error wiring

| # | Check | Tier | How to verify |
|---|---|---|---|
| 25 | Processors route errors to error wires when they exist | E6 | Wire error wire, trigger error, check error signal delivery |
| 26 | Error signal contract matches reality | E7 | Capture error signal — compare against contract fields |
| 27 | Guide documents error wire behavior (with and without error wires) | E6 | Read guide — are both behaviors explained? |
| 28 | Error wiring for types with `sideEffects: full` | E6 | Test each side-effectful type with error scenario |

### Playbook coverage

| # | Check | Tier | How to verify |
|---|---|---|---|
| 29 | Playbooks exist (if language has combinable types) | E10 | `vict playbooks` — check language's patterns appear |
| 30 | Every type appears in at least one playbook | E11 | Cross-reference type names against playbook tags |
| 31 | Every entry-point type has downstream pattern | E11 | Check playbooks for entry-point types as first piece |
| 32 | Every side-effectful type has error-handling playbook/variant | E11 | Search playbooks for error tags on relevant types |
| 33 | Playbooks have: name, tags, when, reasoning, graph, choices | E10 | Read each playbook YAML entry |
| 34 | Variants for common modifications | O7 | Read playbook YAML — are variants present? |
| 35 | No playbooks for declarative/structural languages | — | Check: should not exist for lang-space type languages |

### Cross-language readiness

| # | Check | Tier | How to verify |
|---|---|---|---|
| 36 | Cross-connections declared in app.yaml (not grammar.yaml) | E12 | Check app.yaml — grammars never reference each other |
| 37 | Cross-language flows documented in guide | E12 | Read guide — is cross-flows syntax explained? |
| 38 | Processors return targets correctly for cross-language delivery | E12 | Execute cross-language flow — verify data crosses boundary |

### Setup declaration (for scaffolding)

| # | Check | Tier | How to verify |
|---|---|---|---|
| 39 | `setup.config` lists all configuration keys with descriptions | — | Read grammar.yaml — does each config key have description + required? |
| 40 | `setup.config` maps env vars for each key | — | Read grammar.yaml — does each key have env mapping? |
| 41 | `setup.handlers` is true/false | — | Read grammar.yaml |
| 42 | `setup.blueprints` lists blueprint files with descriptions | — | Read grammar.yaml |
| 43 | `setup.extra-files` lists any additional required files | — | Read grammar.yaml |
| 44 | Scaffold can generate complete project from setup alone | — | Mental test: can you generate app.yaml, .env.example, blueprints, handlers from setup? |

---

## Verification Against Existing Languages

### lang-supabase (reference language — built to standard)

| Category | Expected | Actual | Status |
|---|---|---|---|
| M1–M10 (all mandatory) | All pass | All pass | ✅ |
| E1 Properties with descriptions | All described | All described | ✅ |
| E2 Contracts declared | 5 contracts | 5 contracts (query-result, mutation-result, realtime-event, auth-event, storage-result) | ✅ |
| E3 Contracts match reality | After Phase 17 fixes | All fixed (any for varying shapes, required: false for nullable) | ✅ |
| E4 Guide procedures | At least 1 | 7 procedures | ✅ |
| E5 Guide rules | Specific rules | 10 specific rules | ✅ |
| E6 Error wiring | Implemented | Implemented for query, mutation, storage | ✅ |
| E7 Error signal contract | Documented | Documented in edge-properties | ✅ |
| E8 edge-properties | Documented | 3 properties (error, on, carries) | ✅ |
| E10 Playbooks | Required (combinable types) | 5 playbooks across 4 files | ✅ |
| E11 Playbook coverage | Full | All 5 types covered, entry points covered, error handling covered | ✅ |
| E12 Cross-language | Required (needs lang-app) | Declared, documented with cross-flows procedure | ✅ |
| E13 sideEffects | Declared | Declared on all 5 types | ✅ |
| E14 Credentials docs | Required (external service) | setup-client procedure with priority order | ✅ |

### lang-app (production language — updated to standard in Phase 20)

| Category | Expected | Actual | Status |
|---|---|---|---|
| M1–M10 | All pass | All pass | ✅ |
| E1 Properties | All described | All described | ✅ |
| E2 Contracts | Minimal (error-signal) | 1 contract | ✅ (handler output varies — minimal is correct) |
| E3 Contract accuracy | Match reality | Accurate | ✅ |
| E4 Guide procedures | At least 1 | Multiple procedures | ✅ |
| E5 Guide rules | Specific | 11+ specific rules | ✅ |
| E6 Error wiring | For function, external | Implemented | ✅ |
| E8 edge-properties | Documented | 4 properties (error, on, carries, mapping) | ✅ |
| E10 Playbooks | Required | 6 patterns across 3 files | ✅ |
| E13 sideEffects | On relevant types | Declared | ✅ |
| E14 Credentials | N/A (no external service) | N/A | ✅ |
| Setup section | Should have | Present (handlers, blueprints, extra-files) | ✅ |

### lang-ai (focused language — updated to standard in Phase 20)

| Category | Expected | Actual | Status |
|---|---|---|---|
| M1–M10 | All pass | All pass | ✅ |
| E1 Properties | All described | All described | ✅ |
| E2 Contracts | Not required (streaming output varies) | 0 contracts | ✅ (correct per per-language rules) |
| E4 Guide | Has procedures | 4 procedures + 10 rules | ✅ |
| E6 Error wiring | Minimal (no side effects) | Basic | ✅ |
| E10 Playbooks | Not required (simple pipeline) | None | ✅ (correct per per-language rules) |
| E13 sideEffects | Should declare | Declared | ✅ |
| E14 Credentials | Should document config | setup-session procedure | ✅ |
| Setup section | Should have config | Present (model, thinkingLevel, tools, cwd, offline config) | ✅ |

### lang-space (declarative language — updated to standard in Phase 20)

| Category | Expected | Actual | Status |
|---|---|---|---|
| M1–M10 | All pass | All pass | ✅ |
| E1 Properties | All described | All described | ✅ |
| E2 Contracts | Not required (no data flow) | None | ✅ (correct per per-language rules) |
| E4 Guide | Not required (structural) | No guide | ✅ (correct per per-language rules) |
| E6 Error wiring | Not required (no side effects) | None | ✅ (correct per per-language rules) |
| E10 Playbooks | Not required (declarative) | None | ✅ (correct per per-language rules) |
| Setup section | Minimal (handlers: false) | Present (handlers: false, blueprints, layout.yaml extra-file) | ✅ |

---

## Document History

- **v1.0** (2026-05-29) — Initial version. Derived from Phase 17 evaluation, language creation guide, playbook guide, and comparative analysis of all four production languages.
