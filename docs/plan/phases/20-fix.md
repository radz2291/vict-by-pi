# Phase 20 — Fix Languages to Standard

> **This is a spec, not a one-shot instruction.** It's written once and reused for every round of the fix loop. It reads whatever the latest audit report contains — it doesn't assume specific failures.

Read the latest audit report at `docs/work/evals/phase19-audit.md`. If there are multiple rounds, always read the highest-numbered: `phase19-audit.md`, `phase19-audit-r2.md`, etc.

Close every gap. Not just the critical ones — all of them.

---

## Rules

1. **Read the report first.** Every Partial and Fail in every scorecard is a task. Every item in the Prioritized Fix List is a task.

2. **Triage every item before fixing.** Not every gap needs a code change. Apply this decision framework:

   | Audit says... | Verdict | Action |
   |---|---|---|
   | Missing grammar.yaml section | **Gap** | Add the section to grammar.yaml |
   | Missing guide procedure | **Gap** | Write the procedure in grammar.yaml guide section |
   | Missing setup declaration | **Gap** | Add setup section to grammar.yaml |
   | Missing cross-connections | **Gap** | Add cross-connections to grammar.yaml |
   | Missing contract | **Gap** | Add contract to grammar.yaml, verify processor matches |
   | Contract field type wrong | **Bug** | Fix grammar.yaml contract AND/OR processor code |
   | Error wiring doesn't work | **Bug** | Fix processor to route errors to error wires |
   | Playbook missing for type | **Coverage gap** | Create playbook entry following spec 13 |
   | Item is N/A but standard doesn't say so | **Standard gap** | Flag for Phase 18 update, skip fix |
   | Item fails for ALL languages including supabase | **Standard too strict** | Flag for Phase 18 update |

   **grammar.yaml is the primary fix target.** Most gaps are missing or incomplete grammar.yaml sections. Processor code changes are secondary — only when contracts or error wiring are broken.

3. **Fix in priority order.** Critical (mandatory fails) first. Then important (expected fails). Then minor (optional fails). Within each tier, fix by language: lang-app first (most used), then lang-ai, then lang-space.

4. **Run all tests after every change.**
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/<package> && npm test
   ```
   After fixing one language, run its tests. After all fixes, run EVERY package's tests:
   ```bash
   for pkg in engine grammar lang-app lang-ai lang-space lang-supabase runtime agent; do
     echo "=== $pkg ===" && cd /Users/YBRJ/Desktop/RZ/Vict/$pkg && npm test
   done
   ```

5. **Don't change the engine, grammar, or runtime packages.** The fix scope is language modules only:
   - `lang-app/grammar.yaml` and `lang-app/src/`
   - `lang-ai/grammar.yaml` and `lang-ai/src/`
   - `lang-space/grammar.yaml` and `lang-space/src/`
   - `lang-app/playbooks/` (if playbook coverage gaps)

   If an audit item requires engine/grammar/runtime changes, document it in `docs/spec/17-gap-documentation.md` instead of fixing it.

6. **Don't change lang-supabase.** It's the reference. If it fails an audit item, the standard is wrong, not lang-supabase. Flag it.

7. **Follow the guide format from lang-supabase.** When adding guide procedures, contracts, or setup sections to other languages, follow the quality and format established by lang-supabase/grammar.yaml. It's the reference implementation.

8. **For playbook creation, follow spec 13.** Read `docs/spec/13-playbook-creation.md` before creating any new playbooks. Follow the general path. Use the quality criteria from Section 5.

9. **Document what you can't fix.** Framework gaps go to `docs/spec/17-gap-documentation.md`. Standard issues get flagged in the fix summary.

10. **Update the report.** When you're done, append a "Fix Summary" section to the audit report. List:
    - What you fixed (per language)
    - What you documented as framework gaps
    - What you flagged as standard issues
    - Remaining items (if any)

---

## Setup sections — the pattern

Every language gets a `setup` section in grammar.yaml. Follow this schema:

```yaml
  setup:
    config:
      - name: <key>
        description: "<what it is>"
        required: true/false
        env: <ENVIRONMENT_VARIABLE_NAME>
    blueprints:
      - file: <blueprint-filename>
        description: "<what it's for>"
    handlers:
      path: handlers/
      description: "<what handlers do>"
      # OR
      handlers: false
    extra-files: []
```

Reference implementations:
- `lang-supabase/grammar.yaml` — has config (url, key), blueprint, no handlers
- `lang-app/grammar.yaml` — has blueprint, has handlers, no config
- `lang-ai/grammar.yaml` — will need config for Pi SDK
- `lang-space/grammar.yaml` — has extra-files (layout.yaml)

---

## This is done when

- Every Critical item in the audit is fixed or documented
- Every Important item in the audit is fixed or documented
- Every Minor item is fixed, documented, or deferred with reason
- All tests pass in all packages
- A fresh re-run of the audit (Phase 19) would show all mandatory items passing
- Fix Summary appended to the audit report
