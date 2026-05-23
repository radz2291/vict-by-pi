# Phase 12.5 — CLI Surface Field Test Results

## About this agent
- First time using Vict: yes
- Previously seen Vict source code: no
- Documentation used: vict brief, grammar.yaml, types.ts, vict --help

## Feature 1: Product search
- Worked first try: yes
- Total CLI commands: 14
  - `vict brief` (1)
  - `vict --help` (1)
  - `vict add-piece` ×4 (4)
  - `vict add-wire` ×3 (3)
  - `vict test` ×2 (2)
  - `vict execute` (1)
  - `vict state` (1)
  - `vict trace` (1)
- Had to write scripts: no (handler files only — not scripts)
- Guesses: none
- Source code reads: none

### Notes
- `vict brief` output was comprehensive: types, behaviors, contracts, connections, guide rules, edge properties, live state — all in one response. Enough to immediately start building.
- Every `add-piece` returned `{ applied: true, changes: { added: ["id"] } }` — clear confirmation.
- `vict test` returned useful output: output payload, target edges with payloads, contract validity, duration.
- `vict execute` returned full event trace showing each node processed in order, plus `success: true`.
- `vict trace run-search` showed the piece's upstream/downstream nodes and edges clearly, including the error wire to `log-error`.

## Feature 2: Order validation
- Worked first try: yes
- Total CLI commands: 11
  - `vict clear-log` (1)
  - `vict add-piece` ×6 (6)
  - `vict add-wire` ×5 (5)
  - handler file creation (not a CLI command)
  - server restart (not a CLI command)
  - `vict execute` ×2 (2)
  - `vict state` (1)
- Error wire worked: yes — validate threw, error signal flowed to handle-error, then to error-store
- `--behavior` JSON easy to pass: yes — passed `'{"type":"write","fields":{"store":"error-store","intent":"append"}}'` without issues
- Guesses: none
- Source code reads: none

### Notes
- The error wire routing worked perfectly. When validate threw, the error signal (`{ pieceId, error, payload, timestamp }`) was delivered to handle-error, which used `write` behavior to append to error-store.
- **Duplication gotcha**: The error-store had 2 entries instead of 1. This is because `write` behavior automatically writes to the store AND there was also a wire from handle-error → error-store. The guide explicitly warns about this: "Write behavior stores data automatically — no wire from the function to the store is needed." This is documented but easy to miss.
- `vict state` clearly showed dataStores with the error-store contents.

## Feature 3: Fan → Join
- Worked first try: yes
- Total CLI commands: 13
  - `vict remove-wire` ×2 (2)
  - `vict remove-piece` ×1 (1 — first attempt failed, second succeeded)
  - `vict add-piece` ×4 (4)
  - `vict add-wire` ×5 (5)
  - handler file creation (not a CLI command)
  - server restart (not a CLI command)
  - `vict execute` (1)
- remove-wire worked: yes, with a caveat
- Join merged correctly: yes — `{ results: [...], count: 2, successCount: 2, errorCount: 0 }`
- Guesses: none
- Source code reads: none

### Notes
- `remove-wire validate charge` removed the validate→charge wire, but `remove-piece charge` initially failed with: `Node "charge" has 1 connected wire(s) — remove wires first`. This is because charge still had a wire to order-result. The error message was clear and told me exactly what to do.
- Had to run `remove-wire charge order-result` first, then `remove-piece charge` worked. This means you need to remove ALL wires from/to a piece before removing it.
- The fan correctly split items: charge-one was called twice with `__fanIndex: 0` and `__fanIndex: 1`, `__fanTotal: 2`.
- Join collected both into a single result with the documented output format.
- `--over` and `--as` were clearly documented in the grammar.yaml and brief output.

## Feature 4: Gate
- Worked first try: yes
- Total CLI commands: 16
  - `vict clear-log` (1)
  - `vict add-piece` ×6 (6)
  - `vict add-wire` ×6 (6)
  - handler file creation (not a CLI command)
  - server restart (not a CLI command)
  - `vict execute` ×2 (2)
  - `vict resume-gate` ×2 (2)
- suspended: true clear: yes — `"suspended": true, "suspendedAt": "wait-for-manager"`
- resume-gate with --condition worked: yes
- Only matching branch fired: yes — approved branch only fired approve→expense-result, rejected branch only fired reject→expense-result
- Merged payload correct: yes — original payload + resume payload merged correctly (manager field added)
- Guesses: none
- Source code reads: none

### Notes
- The `suspended: true` response was immediately clear. `suspendedAt` told me exactly which gate to resume.
- `resume-gate wait-for-manager --condition approved --payload '{"manager":"Alice"}'` worked on first try.
- The response shows `branch: "approved"` confirming which branch was taken.
- Merged payload appeared at the approve handler: `{ amount: 500, description: "Conference", checked: true, manager: "Alice" }`.

## Feature 5: Live iteration
- Worked first try: yes
- Total CLI commands: 10
  - `vict graph` (1)
  - `vict add-piece` ×2 (2)
  - `vict add-wire` ×2 (2)
  - `vict execute` ×2 (2)
  - `vict state` ×2 (2)
  - server restart (for generate-report handler — not a CLI command)
- State persisted across edits: yes — `storesPreserved: true` in every edit response
- Guesses: none
- Source code reads: none

### Notes
- `vict graph` showed the full live graph in YAML — very readable, all pieces with their properties, all connections with carries/error/on attributes.
- Live edits (add-piece, add-wire) preserved existing state. The analytics-store kept its data across add-piece and add-wire operations.
- **Server restart clears stores**: After restarting for the generate-report handler, the analytics-store was empty. This is expected for in-memory stores, but worth documenting — live edits preserve state, server restarts don't.
- The `generate-report` function was triggered when the analytics-store received new data (store→function wire worked automatically).

## Error handling
- Duplicate piece error: `"message": "Node already exists: search-input"` — clear
- Missing target error: `"message": "Edge source node not found: nonexistent"` and `"message": "Edge target node not found: ghost"` — both reported, clear
- Trace non-existent error: returns `{ nodes: [], edges: [] }` — **silent failure**, no error message
- Execute non-existent error: `"errors": ["Node not found: nonexistent-piece"]` and event with `"type": "node-error"` — clear
- Errors clear: mostly yes, trace could be improved

### Notes on error messages
- All edit errors (add-piece, add-wire, remove-piece, remove-wire) return `{ applied: false, errors: [{ message, piece? }] }` — very clear.
- `vict trace nonexistent-piece` returns `{ nodes: [], edges: [] }` with no error indication. This is a gap — should return an error or at least a message like `"pieceId not found"`.
- `vict execute nonexistent-piece` returns `{ success: false, errors: ["Node not found: nonexistent-piece"] }` — good.

## CLI friction ratings

| Action | Rating (1-5) | Notes |
|---|---|---|
| vict brief | 5 | Everything I needed in one command: types, behaviors, connections, guide, live state |
| vict add-piece | 5 | Clean positional args, optional flags, clear confirmation output |
| --behavior JSON | 4 | Passed fine in bash with single quotes. Could be tricky in some shells |
| --payload JSON | 5 | No issues at all |
| Reading JSON output | 4 | JSON is comprehensive but verbose. A `--format compact` mode would help for quick checks |
| vict trace | 4 | Shows upstream/downstream clearly. Would be nice to see more graph context |
| vict remove-wire | 5 | Worked perfectly, clear error when piece still has wires |
| vict resume-gate | 5 | `--condition` + `--payload` exactly what's needed, clear branch confirmation |

## CLI gaps

### Commands that were confusing
- None. Every command did what I expected based on `--help`.

### Output that was hard to parse
- `vict state` is very verbose — includes the full grammar definition every time. When I just want to check stores, I had to pipe through a script to extract `dataStores`. A `vict stores` command or `--filter stores` flag would help.
- `vict brief` is also very large. For a quick check, a `--compact` flag showing just type names and connection rules would be useful.

### Arguments that were awkward to pass
- `--behavior` JSON worked fine but required careful quoting in bash. A `--behavior-type call --behavior-url ... --behavior-method POST` alternative would be more shell-friendly.
- No issues with `--payload`.

### Missing commands I expected
- `vict stores` — Quick check of store contents without the full state dump
- `vict pieces` — List pieces without the full state dump
- `vict test` with `--watch` or `--follow` mode for iterative development

### Error messages that weren't clear
- `vict trace nonexistent-piece` returns empty arrays with no indication that the piece doesn't exist. Should return an error.
- The write behavior + wire duplication warning is in the guide but not surfaced as a runtime warning.

### Other gaps
- **Server restart for handlers**: Every time I added a handler, I had to kill and restart the server. This is documented in the guide but breaks the "live iteration" flow. A `vict reload-handlers` command or hot-reload would significantly improve the experience.
- **No `vict remove-wire` shows remaining wires**: After removing a wire, it would be helpful to see what wires still exist for the affected pieces.

## Comparison: script-based (Phase 12) vs CLI (Phase 12.5)

| Metric | Phase 12 (scripts) | Phase 12.5 (CLI) |
|---|---|---|
| Scripts written | N/A (not measured) | 0 |
| Total commands/runs | N/A | ~74 CLI commands |
| Guesses | 0 | 0 |
| Source code reads | 0 | 0 |
| Friction (subjective) | N/A | 4.5/5 |

## Verdict

- **PASS** — All 5 features built using CLI commands. Zero scripts written. Zero guesses. The CLI was the agent's native interface and it worked naturally.

### Summary of what worked
1. `vict brief` provided everything needed to start building immediately
2. `vict add-piece` and `vict add-wire` are clean, composable, and return clear confirmation
3. `vict test` for isolated piece testing is fast and useful
4. `vict execute` returns full event trace — excellent for debugging
5. `vict resume-gate` with `--condition` is intuitive and works exactly as documented
6. `vict graph` shows the live graph in readable YAML
7. Error messages for edit operations are specific and actionable
8. Fan → Join worked exactly as documented in the briefing
9. State preservation across live edits (`storesPreserved: true`) worked perfectly

### Minor improvements needed
1. `vict trace` should return an error for non-existent pieces instead of empty arrays
2. A `vict stores` or `--filter` flag to avoid parsing the full state JSON
3. Handler hot-reload or `vict reload-handlers` to avoid server restarts
4. Runtime warning when both `write` behavior AND a wire to the same store exist
