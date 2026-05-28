# Phase 17 — Playbook Evaluation Report: @vict/lang-supabase (Round 5)

**Date:** 2026-05-28  
**Evaluator:** Fresh agent (zero prior context)  
**Playbooks tested:** 7 base playbooks, 12 variants  
**Server:** Both `ara-app` (8 types) + `supabase` (5 types) loaded, 15 total playbooks

---

## What Worked

### All 7 base playbooks build and execute correctly

| Playbook | buildPlan | Execute | Result |
|---|---|---|---|
| query-with-error-handling | ✅ allApplied | ✅ success | 3 messages for conv-1, ordered by id |
| mutation-flow | ✅ allApplied | ✅ success (insert) | Inserted id=31, status 201 |
| mutation-flow (delete) | ✅ allApplied | ✅ success (delete) | Deleted id=31, status 200 |
| realtime-triggered-query | ✅ allApplied | ✅ success | INSERT event → query conv-1 → "Alice & Bob" |
| auth-triggered-action | ✅ allApplied | ✅ success | SIGNED_IN → map {id: "alice"} → mutation status 200 |
| file-upload-with-metadata | ✅ allApplied | ✅ success | Storage "Bucket not found" error correctly routed via error wire |
| realtime-passthrough | ✅ allApplied | ✅ success | Map extracted {id: "99", text: "Hello world", sender: "bob"} |
| auth-multi-load | ✅ allApplied | ✅ success | Both queries fired: alice's profile + 3 conversations |

### All 12 variants merge correctly

| Variant | Merged graph correct? | Test method |
|---|---|---|
| query-with-error-handling / write-error-to-store | ✅ `${on-error}` → `${error-store}` + `${log-error}` with write behavior | Inspected + executed |
| query-with-error-handling / query-no-error-handling | ✅ Only source → query → sink | Inspected |
| realtime-triggered-query / realtime-triggered-mutation | ✅ Query → map + mutation | Inspected + executed |
| realtime-triggered-query / realtime-with-event-routing | ✅ Added DELETE branch with `on: "DELETE"` | Inspected |
| realtime-triggered-query / realtime-with-update-branch | ✅ Added UPDATE branch: map → mutation → sink | Inspected |
| realtime-passthrough / realtime-with-event-routing | ✅ Added DELETE branch: map → sink | Inspected |
| realtime-passthrough / realtime-to-mutation | ✅ Sink → mutation + sink | Inspected |
| auth-triggered-action / auth-load-user-data | ✅ Mutation → query | Inspected |
| auth-triggered-action / auth-with-event-routing | ✅ Added SIGNED_OUT branch | Inspected |
| auth-multi-load / auth-multi-load-with-write | ✅ Second query → mutation | Inspected |
| file-upload-with-metadata / upload-only | ✅ Tracking mutation removed, storage → sink direct | Inspected |
| mutation-flow / mutation-no-error-handling | ✅ Error handling removed | Inspected |

**Two variants were execution-tested** and produced correct results:
1. `write-error-to-store`: query conv-2 returned 2 messages, store + write-error function in graph but didn't fire (no error occurred).
2. `realtime-triggered-mutation`: realtime INSERT event → map extracted fields → mutation inserted id=32, then cleaned up.

### Complete app built from playbooks only (Step 5 & 5b)

**Step 5 mini-app** (2 flows):
- Flow 1 (query-with-error-handling): load messages for conv-1 → got 3 ✅
- Flow 2 (mutation-flow): insert test message → inserted id=33 → verified present → deleted → verified clean ✅

**Step 5b WhatsApp clone** (4 flows):
- Flow 1 (query-with-error-handling): load messages for conv-1 → 3 messages ✅
- Flow 2 (mutation-flow): send message → inserted id=34, status 201 ✅
- Flow 3 (realtime-passthrough): fake INSERT event → map extracted {id: "34", text: "WhatsApp test message", sender: "bob"} ✅
- Flow 4 (auth-multi-load): SIGNED_IN for alice → profile {id: "alice", display_name: "Alice"} + 3 conversations ✅
- Cleanup: deleted id=34, verified 7 messages remain (3+2+2) ✅

### Discovery and understanding

- `vict playbooks --format compact` shows all 15 playbooks with clear names, tags, and `when` descriptions
- All 5 supabase types (query, mutation, realtime, auth-hook, storage) searchable by tag
- All 7 supabase playbooks tagged `cross-language`
- Reasoning sections are comprehensive — explain *why* each piece exists, warn about pitfalls (e.g., "NEVER wire realtime directly to mutation")
- All `${variables}` appear in choices with clear guidance
- Piece types match grammar.yaml exactly

---

## What Didn't Work

**Nothing failed.** Every command, every playbook, every variant, every execution produced the expected result. No build-plan errors, no graph validation failures, no execution errors (except the expected "Bucket not found" for storage, which correctly routed through the error wire).

---

## Gaps Discovered

**No gaps discovered.** Specifically:

- **No discovery gaps:** All types found via tag search, all playbooks clearly named and described.
- **No understanding gaps:** Every `${variable}` has a clear choice. Reasoning sections explain decisions and pitfalls. No source code reads needed.
- **No build gaps:** Every `buildPlan` call succeeded with `allApplied: true`.
- **No execution gaps:** Every flow produced correct results against live Supabase data.
- **No variant gaps:** All 12 variants merged correctly. The 2 execution-tested variants produced working flows.
- **No coverage gaps:** All 4 coverage categories pass (per-type, entry point, error handling, cross-language).
- **No improvisation needed:** The 4-flow messaging app was built entirely from playbooks without any manual graph editing or source code consultation.

---

## Surface Gap Analysis (Step 7)

During the entire evaluation, there was **not a single moment** where I:
- Couldn't find a playbook for a task I expected to be covered
- Couldn't understand the reasoning or choices
- Had to read source code or raw YAML to figure something out
- Had a `buildPlan` fail without understanding why
- Got a confusing or broken variant merge
- Expected one thing but got another

The only "friction point" was the Step 0 setup — figuring out the exact `app.yaml` format and cross-connections for multi-language boot. This is not a playbook issue; it's a framework configuration issue addressed by `docs/spec/11-language-creation.md` Section 11.

---

## Coverage Checklist (from 13-playbook-creation.md Section 9)

- [x] Every type in grammar.yaml appears in at least one playbook
- [x] Every entry-point type has a downstream pattern
- [x] Every type with sideEffects:full has an error-handling playbook or variant
- [x] Cross-language types have at least one cross-language playbook (all 7 are cross-language)
- [x] Fresh evaluator builds working flows using only playbooks + grammar.yaml
- [x] No evaluator needed to read source code

---

## Overall Assessment

**✅ READY** — A fresh agent can build working Supabase flows using only playbooks, with zero source code reads and zero improvisation.

The playbook catalog for @vict/lang-supabase is complete and production-quality:
- 7 playbooks covering all 5 types
- 12 variants covering common modifications
- Clear reasoning, choices, and `when` descriptions
- Error handling on all side-effect types
- Cross-language patterns correctly wired and tagged
- A realistic 4-flow messaging app built end-to-end from playbooks alone

**Recommendation:** No fixes needed. The playbook catalog passes clean.
