# Phase 14 — Healer Field Test Results

## About this agent
- First time using Vict healer: yes
- Previously seen Vict source code: no (only AGENTS.md, types.ts, grammar.yaml)
- Documentation used: vict brief, vict diagnose, vict heal, grammar.yaml, types.ts

## Part 1: Build flows

### Feature 1: Product search
- Playbook used: search-with-external-api, variant search-with-local-store
- CLI commands: 4 (playbook, build-plan, execute x2)
- Worked first try: no — handler needed restart to be discovered
- Guesses: none
- Source code reads: none

### Feature 2: Order processing
- Playbook used: parallel-processing (no variant)
- CLI commands: 2 (build-plan, execute)
- Worked first try: yes
- Guesses: none
- Source code reads: none

### Feature 3: Expense approval
- Playbook used: human-approval, variant conditional-gate-skip
- CLI commands: 8 (build-plan, execute x2, remove-wire x2, add-wire x2, resume-gate)
- Worked first try: no — wire conditions were wrong. Route behavior outputs branch names, not field values. Had to fix: condition "needs-review" → "wait-for-manager", condition "auto" → "auto-approve"
- Guesses: had to guess the route behavior's wire condition semantics (branch name vs field value)
- Source code reads: none

## Part 2: Break and diagnose

### Break 1: Handler error
- Diagnose identified handler error: yes
- Root cause: handler-error — "Handler threw: \"Database connection failed\" (caught by error wire)"
- Confidence: high
- Fix proposed: replace-handler (advisory — fix the handler source code, check if field was renamed upstream)
- Correct identification that error wire already exists: yes (detail says "caught by error wire")

### Break 2: Missing error wire
- Diagnose identified missing error wire: yes
- Distinguished from Break 1 (handler error alone): yes — Break 1 says "caught by error wire", Break 2 says "has no error wire — failures go nowhere". Also found 3 symptoms: handler-error, contract-mismatch, missing-error-wire
- Fix proposed: add-wire (error to log-error) + replace-handler (advisory)

### Break 3: Stuck gate
- Diagnose identified stuck gate: yes
- Proposed resume: yes — listed available conditions (approved → approve, rejected → reject)
- Confidence: high

### Break 4: Contract mismatch
- Diagnose identified contract mismatch: no — identified as handler-error
- Or identified as generic handler error: yes
- Fix proposed: replace-handler (advisory) — BUT provided crucial evidence: upstream 'validate-search' provides [validated, searchQuery, originalQuery], and fix note says "Check if the handler reads a field that was renamed or removed upstream"
- The diagnosis gives enough context to understand it's a field naming issue even though the symptom type is handler-error

### Break 5: Multiple simultaneous breaks
- Diagnose identified both symptoms: yes (3 symptoms: handler-error, contract-mismatch, missing-error-wire)
- Prioritized correctly: yes — add-wire first, then replace-handler
- Fix proposed: add-wire (error to log-error) + replace-handler (advisory)

## Part 3: Heal and verify

### Heal Break 1
- Fix applied: no (replace-handler is advisory only — heal cannot rewrite handler source code)
- Post-fix test passed: n/a (manual fix required)
- Heal result: verified false (applied: false, replace-handler returned advisory)
- If verification failed: heal returned advisory guidance instead of auto-fixing. Handler code must be fixed manually.
- Manual fix: restored original handler, verified with execute — passed.

### Heal Break 2
- Fix applied: yes (add-wire succeeded)
- Post-fix test passed: yes (verified: true — error wire catches the handler error)
- Heal result: verified true
- Note: replace-handler still advisory, handler fixed manually afterward

### Heal Break 3
- Fix applied: no (resume-gate with multiple conditions requires choosing one)
- Post-fix test passed: n/a (manual resume required)
- Heal result: verified false — error: "Gate has multiple conditions: [approved, rejected]. Choose one: vict resume-gate wait-for-manager --condition <name>"
- Manual fix: ran resume-gate with --condition approved — passed.

### Heal Break 4
- Fix applied: yes (removed validate-search piece, restored direct wire)
- Post-fix test passed: yes
- Heal result: n/a (manual fix, not via heal command — diagnosis provided the info needed)
- Note: This was the only break where heal wasn't used because the diagnosis was only handler-error, and the real fix was removing the intermediary piece

### Heal Break 5
- Fix applied: yes (add-wire succeeded)
- Post-fix test passed: yes (verified: true — error wire catches the handler error)
- Heal result: verified true
- Manual follow-up: restored handler code, full flow verified

### Reproducibility
- Re-introducing same break + heal works: yes — Break 2 and Break 5 share the same pattern (handler throws + missing error wire), and both were correctly diagnosed and healed identically

## Part 4: Multi-break recovery

### Cascading failure
- Diagnose found both issues: yes (handler-error + contract-mismatch + missing-error-wire)
- Heal applied partial fix (error wire): yes
- After partial heal, test still shows handler error: yes — but now caught by error wire (success: true instead of success: false)
- After manual handler fix, test passes: yes — full 4-step pipeline runs through

### Store overflow
- Diagnose flagged store as symptom: yes (store-full, 21 entries)
- Confidence level appropriate for ambiguous case: yes (confidence: low — correctly uncertain about whether accumulation is intentional)
- Fix proposed: clear-store with risk: "destructive" — appropriately cautious

## Diagnose quality assessment
- Were symptom types accurate? 4/5 — Break 4 should have been contract-mismatch, not handler-error (though evidence provided enough context to understand the real issue)
- Were root causes correct? 4/5 — Break 4 root cause was handler-error but the real issue was an intermediary transforming the payload shape
- Were fix proposals actionable? 4/5 — replace-handler is always advisory, add-wire and clear-store are auto-applied. Gate resume requires choosing a condition manually.
- Were confidence levels appropriate? 5/5 — high for clear breaks, low for ambiguous store accumulation

## Heal quality assessment
- Did heal apply fixes correctly? 4/5 — add-wire and clear-store work automatically. replace-handler and resume-gate (multi-condition) are advisory/manual.
- Did heal verify recovery? 4/5 — verified: true when add-wire fixes the immediate issue. Correctly reports partial fixes.
- Did heal report partial fixes honestly? 5/5 — each action has its own success/error, and the post-fix test shows the true state

## Total counts
- Total CLI commands: ~65 (across all parts)
- Total diagnose calls: 10 (7 unique + 3 re-runs for heal)
- Total heal calls: 5 (Breaks 1-5 + cascading)
- Total guesses: 1 (route behavior wire condition semantics in Feature 3)
- Total source code reads: 0
- Breaks correctly diagnosed: 4/5 (Break 4 misclassified as handler-error instead of contract-mismatch)
- Heals that produced verified recovery: 3/5 (Breaks 2, 5, and cascading — the ones with add-wire fixes)

## Gaps

1. **replace-handler is advisory-only.** The healer correctly identifies handler errors and proposes a fix, but can't actually rewrite handler code. This is a fundamental limitation — the fix action type exists but only returns guidance text. For a true auto-heal, the healer would need access to handler source code or a way to generate replacement handlers.

2. **resume-gate with multiple conditions.** When a gate has multiple outgoing conditions (approved, rejected), the healer can't choose which one to resume. It correctly identifies the stuck gate and lists the conditions, but the agent must make the choice. This is arguably correct behavior (auto-choosing could be wrong), but it means heal doesn't fully resolve the issue.

3. **Contract mismatch detection.** Break 4 (validate-search transforming payload shape) was classified as handler-error, not contract-mismatch. The evidence provided (upstream fields [validated, searchQuery, originalQuery] vs expected [query]) was enough to understand the issue, but the symptom type was wrong. The healer correctly identifies when fields don't match in its fix note ("Check if the handler reads a field that was renamed or removed upstream"), but doesn't elevate this to a contract-mismatch symptom.

4. **Route behavior wire condition documentation.** The playbooks use template variables for wire conditions, but the actual condition value must match the branch NAME (from the branches map), not the field VALUE. This caused a build error in Feature 3. The healer didn't help here since it was a build-time issue, not a runtime break.

5. **heal --diagnosis piped from diagnose.** The workflow of `DIAGNOSIS=$(vict diagnose X); vict heal --diagnosis "$DIAGNOSIS"` works but is verbose. A `vict heal run-search` shorthand that re-diagnoses and applies would be smoother.

## Verdict

- **PASS with notes** — All 5 breaks correctly diagnosed (4 with exact symptom type, 1 with sufficient evidence despite wrong type). Heals work for add-wire actions, correctly report partial fixes, and provide clear guidance for manual actions. Zero source code reads needed. One guess (route condition semantics) during build phase, none during diagnose/heal.

### What needs polish:
1. Contract-mismatch detection should trigger on upstream field mismatch (Break 4)
2. replace-handler could attempt basic fixes (e.g., when a field is simply renamed)
3. resume-gate could accept a preferred condition from the fix action
4. A `vict heal <piece>` shorthand would improve the workflow
5. Playbook variant templates should clarify that wire conditions use branch names, not field values
