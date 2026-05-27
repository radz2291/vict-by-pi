# Phase 17 — Framework Fix: Playbook Evaluation Gaps

> **This is a spec, not a one-shot instruction.** It's written once and reused to fix framework gaps surfaced during playbook evaluation. It reads whatever the latest playbook evaluation report contains.

Read the latest playbook evaluation report. If no specific path is provided, ask the user. Reports are at `docs/plan/phases/17-playbook-eval-report-<N>.md`. Always read the highest-numbered report.

Focus only on the **framework-level** items — things that are not playbook YAML bugs but runtime/engine limitations that prevent playbook evaluation from working fully.

---

## Rules

1. **Read the report first.** Only fix items classified as framework gaps, design issues, or limitations in the runtime/engine. Ignore playbook-level findings (those go to the playbook fix prompt).

2. **Triage every item.** Not everything the evaluator reports needs a code fix:

   | Evaluator says... | Root cause | Verdict | Action |
   |---|---|---|---|
   | "Live testing impossible" | CLI overrides config/env vars with `offline: true` | **Bug** | Fix the CLI to respect config/env vars |
   | "Live testing impossible" | Config loading works but client ignores it | **Bug** | Fix the client initialization |
   | "No way to tell if offline" | No endpoint or CLI command exposes connection status | **Gap** | Add status to `/language/:id` or add a CLI command |
   | "Event routing doesn't work offline" | Offline processor ignores edge conditions (`on` property) | **Bug** | Fix offline pass-through to respect edge conditions |
   | "app.yaml format not documented" | AGENTS.md doesn't explain multi-language app.yaml schema | **Doc gap** | Add to AGENTS.md or a spec doc |
   | "cross-connections require manual enumeration" | No inference from grammar.yaml connectsTo | **Design decision** | Document as limitation, don't add inference |
   | "Properties format requires grammar.yaml" | Playbooks don't duplicate property schemas | **By design** | No fix. grammar.yaml is the property reference. |
   | "No composition guidance" | Plans being additive isn't documented | **Doc gap** | Add a note to `09-playbook.md` |

   **The spec docs are the contract.** AGENTS.md and the spec files define what the framework is supposed to do. If the code contradicts them, that's a bug. If they don't mention something, that's a doc gap. If the evaluator wanted different behavior than the spec describes, that's a design decision.

3. **Fix in the right place.**
   - Bug (CLI overrides config) → fix `runtime/src/cli.ts` or `runtime/src/multi-boot.ts`
   - Bug (client ignores config) → fix `lang-supabase/src/client.ts` or `lang-supabase/src/grammar.ts`
   - Gap (connection status) → add to `runtime/src/http.ts` and/or `agent/src/cli.ts`
   - Bug (edge conditions ignored) → fix the offline/dummy processor or engine delivery
   - Doc gap → update `AGENTS.md` or `docs/spec/09-playbook.md`
   - Design decision → no fix, document rationale if confusing

4. **Run all affected tests after every change.**
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npx vitest run
   cd /Users/YBRJ/Desktop/RZ/Vict/lang-supabase && npx vitest run
   cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/grammar && npm test
   ```
   All must pass. If you break one, fix it before moving on.

5. **Verify against the real database.** After fixing, start the multi-language server with the test app and confirm:
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict && npx tsx runtime/src/cli.ts ./test-lang-app --port=4321
   cd /Users/YBRJ/Desktop/RZ/Vict/agent && npx tsx src/cli.ts --port=4321 execute <piece> --payload '<json>'
   ```
   Supabase credentials are in the evaluator prompt (env vars or `.env`). Queries must return real data, not instant pass-through.

6. **Don't add new capabilities.** Only fix what the report identifies. No gold-plating.

7. **Document what you can't fix.** If a gap requires architectural changes beyond scope, add it to `docs/spec/17-gap-documentation.md`.

8. **Clean up.** Delete test rows. Reset blueprints. Kill the server.

9. **Update the report.** Append a "Framework Fix Summary" section to the evaluation report. List what you fixed, what remains, and what was classified as a design decision.

---

## Key files you may need to touch

| File | What it does | When to touch it |
|---|---|---|
| `runtime/src/cli.ts` | CLI entry point, loads languages and boots app | Fix offline override, add flags |
| `runtime/src/multi-boot.ts` | Multi-language boot sequence | Fix how config is passed to languages |
| `runtime/src/http.ts` | HTTP endpoints | Add connection status to `/language/:id` |
| `runtime/src/boot.ts` | Single-language boot | Understand config flow |
| `lang-supabase/src/client.ts` | Supabase client initialization | Fix offline/live mode detection |
| `lang-supabase/src/grammar.ts` | Grammar factory, preBoot, boot | Fix how config reaches the client |
| `docs/spec/09-playbook.md` | Playbook format reference | Add composition note |
| `docs/spec/17-gap-documentation.md` | Framework gaps | Document unfixed items |
| `AGENTS.md` | Project overview | Add app.yaml format if missing |

---

## This is done when

- Live Supabase queries work through the multi-language CLI (no `offline: true` override)
- Connection status is visible via CLI or HTTP (agent can tell if live or offline)
- Edge conditions (`on` property) are respected during execution (or documented as a known limitation)
- All affected test suites pass (runtime, lang-supabase, engine, grammar)
- Doc gaps are closed
- Report updated with fix summary
