# Docs Clean-Up — Restructure the Documentation Directory

## Before you start

1. This is a file reorganization task. You will move and rename files. You will NOT edit file contents (except AGENTS.md path references).
2. Read `AGENTS.md` — it references file paths that will change. You'll need to update those references.
3. Work inside `/Users/YBRJ/Desktop/RZ/Vict/docs/`.

## Current state

63 markdown files in two flat directories with no structure, inconsistent naming, and no index:

```
docs/
  fundementals/              ← 48 files, flat
    01-PROPOSAL.md           ← spec (source of truth)
    02-PRINCIPLES.md         ← spec
    03-ARCHITECTURE.md       ← spec
    04-AGENT.md              ← spec
    05-GATEWAY.md            ← spec
    06-TEMPLATES.md          ← spec
    07-IMPLEMENTATION.md     ← migration plan
    08-MIGRATION-MAP.md      ← migration plan
    09-PHASE-0.md → 16.md    ← 17 original phase prompts
    09-PHASE-11.5.md, .6, .7 ← 3 interim phase prompts
    09-PHASE-12-EVAL.md      ← eval prompt
    09-PHASE-12-FIELD-TEST.md ← field test prompt
    09-PHASE-12.5A.md, .5B.md ← phase prompts (CLI)
    09-PHASE-13.md           ← original phase prompt (superseded)
    09-PHASE-14.md           ← original phase prompt (superseded)
    09-PHASE-15.md           ← original phase prompt (superseded)
    09-PHASE-16.md           ← original phase prompt (superseded)
    phase1-results.md → phase12-results-01.md ← 15 eval results
    phase12-eval-fresh.md    ← eval result (different naming!)

  fundementals/v4-B/         ← 15 files, flat
    09-PHASE-12-FIX.md       ← fix prompt
    09-PHASE-12-FIX-2.md → FIX-6.md ← 5 more fix prompts
    09-PHASE-12.5-FIX.md     ← fix prompt
    09-PHASE-12.5-FIX-2.md, FIX-3.md ← 2 more fix prompts
    09-PHASE-13A.md          ← rewritten phase prompt (supersedes 09-PHASE-13.md)
    09-PHASE-13B.md          ← rewritten eval prompt
    09-PHASE-14.md           ← rewritten phase prompt (supersedes fundementals/09-PHASE-14.md)
    09-PHASE-15.md           ← rewritten phase prompt (supersedes fundementals/09-PHASE-15.md)
    09-PHASE-16.md           ← rewritten phase prompt (supersedes fundementals/09-PHASE-16.md)
    phase12.5-results.md     ← eval result
```

Problems:
1. **No structure** — specs, plans, prompts, fixes, and eval results are all flat
2. **Two directories** — `fundementals/` and `fundementals/v4-B/` with no clear separation
3. **Superseded files** — original Phase 13-16 prompts in root were replaced by rewritten versions in v4-B
4. **Inconsistent naming** — `phase12-results-01.md` vs `phase12-eval-fresh.md` vs `phase12.5-results.md`
5. **`09-` prefix everywhere** — legacy of when everything was one numbered sequence

## Target structure

```
docs/
  spec/                         ← Source of truth (what the framework IS)
    01-proposal.md
    02-principles.md
    03-architecture.md
    04-agent.md
    05-gateway.md
    06-templates.md

  plan/                         ← Migration plan + phase prompts
    implementation.md
    migration-map.md
    phases/
      00.md → 16.md             ← Phase prompts (renamed from 09-PHASE-X.md)
      11.5.md, 11.6.md, 11.7.md
      12-eval.md                ← eval prompt
      12-field-test.md          ← field test prompt
      12-fix-1.md → 12-fix-6.md
      12.5a.md, 12.5b.md
      12.5-fix-1.md → 12.5-fix-3.md
      13a.md, 13b.md
      14.md, 15.md, 16.md

  work/                         ← Ephemeral: eval results, build artifacts
    evals/
      phase01-results.md → phase12-results-01.md
      phase12-eval-fresh.md
      phase12.5-results.md
```

## Step-by-step instructions

### Step 1: Create the new directory structure

```bash
cd /Users/YBRJ/Desktop/RZ/Vict

mkdir -p docs/spec
mkdir -p docs/plan/phases
mkdir -p docs/work/evals
```

### Step 2: Copy specs (NOT move — keep originals until Step 8)

These are the 6 source-of-truth documents. Lowercase filenames:

```bash
cp docs/fundementals/01-PROPOSAL.md docs/spec/01-proposal.md
cp docs/fundementals/02-PRINCIPLES.md docs/spec/02-principles.md
cp docs/fundementals/03-ARCHITECTURE.md docs/spec/03-architecture.md
cp docs/fundementals/04-AGENT.md docs/spec/04-agent.md
cp docs/fundementals/05-GATEWAY.md docs/spec/05-gateway.md
cp docs/fundementals/06-TEMPLATES.md docs/spec/06-templates.md
```

### Step 3: Copy migration plan

```bash
cp docs/fundementals/07-IMPLEMENTATION.md docs/plan/implementation.md
cp docs/fundementals/08-MIGRATION-MAP.md docs/plan/migration-map.md
```

### Step 4: Copy phase prompts

**From root `fundementals/`** — the original phase prompts (0-12, 12.5A/B):

```bash
# Phases 0-12 (original prompts)
cp docs/fundementals/09-PHASE-0.md docs/plan/phases/00.md
cp docs/fundementals/09-PHASE-1.md docs/plan/phases/01.md
cp docs/fundementals/09-PHASE-2.md docs/plan/phases/02.md
cp docs/fundementals/09-PHASE-3.md docs/plan/phases/03.md
cp docs/fundementals/09-PHASE-4.md docs/plan/phases/04.md
cp docs/fundementals/09-PHASE-5.md docs/plan/phases/05.md
cp docs/fundementals/09-PHASE-6.md docs/plan/phases/06.md
cp docs/fundementals/09-PHASE-7.md docs/plan/phases/07.md
cp docs/fundementals/09-PHASE-8.md docs/plan/phases/08.md
cp docs/fundementals/09-PHASE-9.md docs/plan/phases/09.md
cp docs/fementals/09-PHASE-10.md docs/plan/phases/10.md
cp docs/fundementals/09-PHASE-11.md docs/plan/phases/11.md
cp docs/fundementals/09-PHASE-11.5.md docs/plan/phases/11.5.md
cp docs/fundementals/09-PHASE-11.6.md docs/plan/phases/11.6.md
cp docs/fundementals/09-PHASE-11.7.md docs/plan/phases/11.7.md
cp docs/fundementals/09-PHASE-12.md docs/plan/phases/12.md
cp docs/fundementals/09-PHASE-12-EVAL.md docs/plan/phases/12-eval.md
cp docs/fundementals/09-PHASE-12-FIELD-TEST.md docs/plan/phases/12-field-test.md
cp docs/fundementals/09-PHASE-12.5A.md docs/plan/phases/12.5a.md
cp docs/fundementals/09-PHASE-12.5B.md docs/plan/phases/12.5b.md
```

**From `fundementals/v4-B/`** — the fix prompts and rewritten phase prompts:

```bash
# Fix prompts (Phase 12)
cp docs/fundementals/v4-B/09-PHASE-12-FIX.md docs/plan/phases/12-fix-1.md
cp docs/fundementals/v4-B/09-PHASE-12-FIX-2.md docs/plan/phases/12-fix-2.md
cp docs/fundementals/v4-B/09-PHASE-12-FIX-3.md docs/plan/phases/12-fix-3.md
cp docs/fundementals/v4-B/09-PHASE-12-FIX-4.md docs/plan/phases/12-fix-4.md
cp docs/fundementals/v4-B/09-PHASE-12-FIX-5.md docs/plan/phases/12-fix-5.md
cp docs/fundementals/v4-B/09-PHASE-12-FIX-6.md docs/plan/phases/12-fix-6.md

# Fix prompts (Phase 12.5)
cp docs/fundementals/v4-B/09-PHASE-12.5-FIX.md docs/plan/phases/12.5-fix-1.md
cp docs/fundementals/v4-B/09-PHASE-12.5-FIX-2.md docs/plan/phases/12.5-fix-2.md
cp docs/fundementals/v4-B/09-PHASE-12.5-FIX-3.md docs/plan/phases/12.5-fix-3.md

# Rewritten phase prompts (these supersede the originals in root)
cp docs/fundementals/v4-B/09-PHASE-13A.md docs/plan/phases/13a.md
cp docs/fundementals/v4-B/09-PHASE-13B.md docs/plan/phases/13b.md
cp docs/fundementals/v4-B/09-PHASE-14.md docs/plan/phases/14.md
cp docs/fundementals/v4-B/09-PHASE-15.md docs/plan/phases/15.md
cp docs/fundementals/v4-B/09-PHASE-16.md docs/plan/phases/16.md
```

**IMPORTANT:** The root `fundementals/09-PHASE-13.md`, `09-PHASE-14.md`, `09-PHASE-15.md`, `09-PHASE-16.md` are the ORIGINAL versions that were superseded by the rewritten versions in `v4-B/`. Do NOT copy the originals from root for phases 13-16. Only copy the v4-B versions.

### Step 5: Copy eval results

```bash
# Phase 1-10 results (from root)
cp docs/fundementals/phase1-results.md docs/work/evals/phase01-results.md
cp docs/fundementals/phase2-results.md docs/work/evals/phase02-results.md
cp docs/fundementals/phase3-results.md docs/work/evals/phase03-results.md
cp docs/fundementals/phase4-results.md docs/work/evals/phase04-results.md
cp docs/fundementals/phase5-results.md docs/work/evals/phase05-results.md
cp docs/fundementals/phase6-results.md docs/work/evals/phase06-results.md
cp docs/fundementals/phase7-results.md docs/work/evals/phase07-results.md
cp docs/fundementals/phase8-results.md docs/work/evals/phase08-results.md
cp docs/fundementals/phase9-results.md docs/work/evals/phase09-results.md
cp docs/fundementals/phase10-results.md docs/work/evals/phase10-results.md

# Phase 11 results (from root)
cp docs/fundementals/phase11-results-01.md docs/work/evals/phase11-results-01.md
cp docs/fundementals/phase11-results-02.md docs/work/evals/phase11-results-02.md
cp docs/fundementals/phase11-results-03.md docs/work/evals/phase11-results-03.md
cp docs/fundementals/phase11-results-04.md docs/work/evals/phase11-results-04.md

# Phase 12 results (from root)
cp docs/fundementals/phase12-results-01.md docs/work/evals/phase12-results-01.md
cp docs/fundementals/phase12-eval-fresh.md docs/work/evals/phase12-eval-fresh.md

# Phase 12.5 results (from v4-B)
cp docs/fundementals/v4-B/phase12.5-results.md docs/work/evals/phase12.5-results.md
```

### Step 6: Verify the new structure

Run these checks. Every file must exist. No file should be missing.

```bash
# Specs — 6 files
ls docs/spec/ | wc -l  # should be 6

# Plan — 2 top-level + phases
ls docs/plan/*.md | wc -l  # should be 2
ls docs/plan/phases/*.md | wc -l  # should be 33

# Work — eval results
ls docs/work/evals/*.md | wc -l  # should be 17

# Total
find docs/spec docs/plan docs/work -name "*.md" | wc -l  # should be 58
```

Expected counts:
- `docs/spec/`: 6 files
- `docs/plan/`: 2 files (implementation.md, migration-map.md)
- `docs/plan/phases/`: 33 files (17 original phases + 3 interim + 2 eval/field-test + 2 12.5A/B + 6 phase-12-fixs + 3 12.5-fixs + 2 13a/b + 3 14/15/16)
- `docs/work/evals/`: 17 files (10 phase 1-10 + 4 phase 11 + 2 phase 12 + 1 phase 12.5)
- **Total: 58 files**

### Step 7: Update AGENTS.md references

Read `/Users/YBRJ/Desktop/RZ/Vict/AGENTS.md`. Find all file path references and update them:

| Old path | New path |
|---|---|
| `PRINCIPLES.md` | `docs/spec/02-principles.md` |
| `engine/src/types.ts` | (no change — code paths stay the same) |
| References to `docs/fundementals/` | `docs/plan/phases/` or `docs/spec/` depending on context |

Specifically, the "Read These First" table and any other file references in AGENTS.md need updating. Search for `fundementals` and update each reference.

**Do NOT change code paths** (like `engine/src/types.ts`) — those are file system paths, not documentation paths. Only change documentation references.

### Step 8: Verify AGENTS.md updates

After updating AGENTS.md:

1. Every file path referenced in AGENTS.md must exist at the new location
2. No reference should point to the old `docs/fundementals/` paths
3. Code file paths (engine/src/*, lang-app/src/*, etc.) must be unchanged

### Step 9: Commit the new structure

```bash
cd /Users/YBRJ/Desktop/RZ/Vict

# Add all new files
git add docs/spec/ docs/plan/ docs/work/

# Add updated AGENTS.md
git add AGENTS.md

# Commit
git commit -m "Restructure docs: spec/ plan/ work/ directories

Specs (01-06) → docs/spec/ (source of truth)
Plan + phases → docs/plan/ (migration strategy + all phase prompts)
Eval results → docs/work/evals/ (build history)

Lowercase filenames. No 09- prefix. Superseded files not carried over."
```

### Step 10: Do NOT delete the old directories yet

Leave `docs/fundementals/` and `docs/fundementals/v4-B/` in place for now. They serve as a backup during the transition period. After confirming the new structure works (a few days), delete them in a separate commit.

If you want to clean up immediately, delete after the commit:

```bash
git rm -r docs/fundementals/
git commit -m "Remove old fundementals/ directory after restructure"
```

## Verification checklist

After completing all steps, verify:

- [ ] `docs/spec/` contains exactly 6 files (01-proposal.md through 06-templates.md)
- [ ] `docs/plan/implementation.md` exists
- [ ] `docs/plan/migration-map.md` exists
- [ ] `docs/plan/phases/` contains 33 files with clean names (no `09-PHASE-` prefix)
- [ ] `docs/work/evals/` contains 17 result files with consistent naming
- [ ] No file in the new structure has the `09-PHASE-` prefix
- [ ] No file in the new structure has ALL-CAPS filename
- [ ] `AGENTS.md` references point to new paths
- [ ] Old `docs/fundementals/` still exists (backup) or is deleted (if immediate cleanup chosen)
- [ ] `git status` shows clean state after commit

## File inventory — exact mapping

For reference, here is every file and exactly where it goes:

### docs/spec/ (6 files)
| Source | Destination |
|---|---|
| `fundementals/01-PROPOSAL.md` | `spec/01-proposal.md` |
| `fundementals/02-PRINCIPLES.md` | `spec/02-principles.md` |
| `fundementals/03-ARCHITECTURE.md` | `spec/03-architecture.md` |
| `fundementals/04-AGENT.md` | `spec/04-agent.md` |
| `fundementals/05-GATEWAY.md` | `spec/05-gateway.md` |
| `fundementals/06-TEMPLATES.md` | `spec/06-templates.md` |

### docs/plan/ (2 files)
| Source | Destination |
|---|---|
| `fundementals/07-IMPLEMENTATION.md` | `plan/implementation.md` |
| `fundementals/08-MIGRATION-MAP.md` | `plan/migration-map.md` |

### docs/plan/phases/ (33 files)
| Source | Destination |
|---|---|
| `fundementals/09-PHASE-0.md` | `plan/phases/00.md` |
| `fundementals/09-PHASE-1.md` | `plan/phases/01.md` |
| `fundementals/09-PHASE-2.md` | `plan/phases/02.md` |
| `fundementals/09-PHASE-3.md` | `plan/phases/03.md` |
| `fundementals/09-PHASE-4.md` | `plan/phases/04.md` |
| `fundementals/09-PHASE-5.md` | `plan/phases/05.md` |
| `fundementals/09-PHASE-6.md` | `plan/phases/06.md` |
| `fundementals/09-PHASE-7.md` | `plan/phases/07.md` |
| `fundementals/09-PHASE-8.md` | `plan/phases/08.md` |
| `fundementals/09-PHASE-9.md` | `plan/phases/09.md` |
| `fundementals/09-PHASE-10.md` | `plan/phases/10.md` |
| `fundementals/09-PHASE-11.md` | `plan/phases/11.md` |
| `fundementals/09-PHASE-11.5.md` | `plan/phases/11.5.md` |
| `fundementals/09-PHASE-11.6.md` | `plan/phases/11.6.md` |
| `fundementals/09-PHASE-11.7.md` | `plan/phases/11.7.md` |
| `fundementals/09-PHASE-12.md` | `plan/phases/12.md` |
| `fundementals/09-PHASE-12-EVAL.md` | `plan/phases/12-eval.md` |
| `fundementals/09-PHASE-12-FIELD-TEST.md` | `plan/phases/12-field-test.md` |
| `fundementals/v4-B/09-PHASE-12-FIX.md` | `plan/phases/12-fix-1.md` |
| `fundementals/v4-B/09-PHASE-12-FIX-2.md` | `plan/phases/12-fix-2.md` |
| `fundementals/v4-B/09-PHASE-12-FIX-3.md` | `plan/phases/12-fix-3.md` |
| `fundementals/v4-B/09-PHASE-12-FIX-4.md` | `plan/phases/12-fix-4.md` |
| `fundementals/v4-B/09-PHASE-12-FIX-5.md` | `plan/phases/12-fix-5.md` |
| `fundementals/v4-B/09-PHASE-12-FIX-6.md` | `plan/phases/12-fix-6.md` |
| `fundementals/09-PHASE-12.5A.md` | `plan/phases/12.5a.md` |
| `fundementals/09-PHASE-12.5B.md` | `plan/phases/12.5b.md` |
| `fundementals/v4-B/09-PHASE-12.5-FIX.md` | `plan/phases/12.5-fix-1.md` |
| `fundementals/v4-B/09-PHASE-12.5-FIX-2.md` | `plan/phases/12.5-fix-2.md` |
| `fundementals/v4-B/09-PHASE-12.5-FIX-3.md` | `plan/phases/12.5-fix-3.md` |
| `fundementals/v4-B/09-PHASE-13A.md` | `plan/phases/13a.md` |
| `fundementals/v4-B/09-PHASE-13B.md` | `plan/phases/13b.md` |
| `fundementals/v4-B/09-PHASE-14.md` | `plan/phases/14.md` |
| `fundementals/v4-B/09-PHASE-15.md` | `plan/phases/15.md` |
| `fundementals/v4-B/09-PHASE-16.md` | `plan/phases/16.md` |

### docs/work/evals/ (17 files)
| Source | Destination |
|---|---|
| `fundementals/phase1-results.md` | `work/evals/phase01-results.md` |
| `fundementals/phase2-results.md` | `work/evals/phase02-results.md` |
| `fundementals/phase3-results.md` | `work/evals/phase03-results.md` |
| `fundementals/phase4-results.md` | `work/evals/phase04-results.md` |
| `fundementals/phase5-results.md` | `work/evals/phase05-results.md` |
| `fundementals/phase6-results.md` | `work/evals/phase06-results.md` |
| `fundementals/phase7-results.md` | `work/evals/phase07-results.md` |
| `fundementals/phase8-results.md` | `work/evals/phase08-results.md` |
| `fundementals/phase9-results.md` | `work/evals/phase09-results.md` |
| `fundementals/phase10-results.md` | `work/evals/phase10-results.md` |
| `fundementals/phase11-results-01.md` | `work/evals/phase11-results-01.md` |
| `fundementals/phase11-results-02.md` | `work/evals/phase11-results-02.md` |
| `fundementals/phase11-results-03.md` | `work/evals/phase11-results-03.md` |
| `fundementals/phase11-results-04.md` | `work/evals/phase11-results-04.md` |
| `fundementals/phase12-results-01.md` | `work/evals/phase12-results-01.md` |
| `fundementals/phase12-eval-fresh.md` | `work/evals/phase12-eval-fresh.md` |
| `fundementals/v4-B/phase12.5-results.md` | `work/evals/phase12.5-results.md` |

### NOT carried over (superseded originals)
| Source | Reason |
|---|---|
| `fundementals/09-PHASE-13.md` | Superseded by `v4-B/09-PHASE-13A.md` + `13B.md` |
| `fundementals/09-PHASE-14.md` | Superseded by `v4-B/09-PHASE-14.md` |
| `fundementals/09-PHASE-15.md` | Superseded by `v4-B/09-PHASE-15.md` |
| `fundementals/09-PHASE-16.md` | Superseded by `v4-B/09-PHASE-16.md` |

## What NOT to do

- Do NOT edit file contents — only move, rename, copy, and update path references in AGENTS.md
- Do NOT copy the superseded files (root Phase 13-16) — only the v4-B versions
- Do NOT delete the old directories until the commit is done and verified
- Do NOT change any code file paths — only documentation references in AGENTS.md
- Do NOT create new documentation — this is reorganization only
- Do NOT rename directories inside the plan/phases folder — follow the naming convention exactly
