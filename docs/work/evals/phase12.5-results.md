# Phase 12.5 — CLI Surface Field Test Results

## About this agent
- First time using Vict: yes
- Previously seen Vict source code: no (per rules, only read AGENTS.md, types.ts, grammar.yaml)
- Documentation used: vict brief, grammar.yaml (not needed), types.ts (not needed)

## Feature 1: Product search
- Worked first try: **yes**
- Total CLI commands: 14 (brief, 4×add-piece, 3×add-wire, 2×test, execute, state, trace, event-log)
- Had to write scripts: **no** (only a handler .ts file, which is app code not a script)
- Guesses: **none** — brief covered everything: types, behaviors, connections, edge properties, and guide rules
- Source code reads: **none**

Notes:
- `vict brief` gave everything needed to start: all types with their properties, all behaviors with fields, connection rules, and a guide with procedures, rules, and edge properties
- Every `add-piece` returned `applied: true` with the piece ID in `changes.added`
- Every `add-wire` returned `applied: true` with edge ID in `changes.added`
- `vict test` showed input/output, targets (downstream pieces), contract validity, and duration — very useful
- `vict execute` returned a clear event timeline with `success: true` and all processed nodes in order
- `vict trace` showed the full subgraph: upstream nodes, the piece itself, and all downstream branches (data + error)
- `vict state` is extremely verbose (includes full grammar definition every time). A `--compact` flag or separate `vict pieces` + `vict stores` would be better for quick checks

## Feature 2: Order validation
- Worked first try: **yes**
- Total CLI commands: 14 (6×add-piece, 5×add-wire, 2×execute, stores)
- Error wire worked: **yes** — invalid order triggered validate error → handle-error → error-store, valid order went validate → charge → order-result
- `--behavior` JSON easy to pass: **yes** — simple single-quoted JSON string in bash
- Guesses: **none**
- Source code reads: **none**

Notes:
- The `write` behavior warning was excellent: "Adding this wire will cause duplicate entries — write behavior already stores data automatically." The CLI caught a real mistake before it happened. The error-store ended up with 2 identical entries (wire + behavior both writing).
- Error signal payload shape was well-structured: `{pieceId, error, payload, timestamp}` — no guessing needed
- `vict stores` was cleaner than `vict state` for checking store contents

## Feature 3: Fan → Join
- Worked first try: **yes**
- Total CLI commands: 12 (remove-wire, remove-piece, 4×add-piece, 5×add-wire, execute)
- `remove-wire` worked: **yes** — returned the removed edge ID
- `remove-piece --cascade` worked: **yes** — removed piece and reported `wiresRemoved: 1`
- Join merged correctly: **yes** — emitted `{results: [...], count: 2, successCount: 2, errorCount: 0}`
- Guesses: **none** — brief explained `--over`, `--as`, fan output format, and join output format
- Source code reads: **none**

Notes:
- Fan correctly split 2 items into individual payloads with `{item, __fanIndex, __fanTotal}`
- Join collected both into a single result and emitted merged output
- Summary handler received the join output and computed total correctly
- `--over items --as item` was clear from the brief's fan description

## Feature 4: Gate
- Worked first try: **yes**
- Total CLI commands: 16 (6×add-piece, 6×add-wire, 2×execute, 2×resume-gate)
- `suspended: true` clear: **yes** — response included `"suspended": true, "suspendedAt": "wait-for-manager"`
- `resume-gate` with `--condition` worked: **yes** — returned `"resumed": true, "branch": "approved"`
- Only matching branch fired: **yes** — approved → only approve path; rejected → only reject path
- Merged payload correct: **yes** — `manager: "Alice"` merged into original expense data
- Guesses: **none** — brief's `resume-gate` procedure was thorough
- Source code reads: **none**

Notes:
- The brief's resume-gate procedure was exactly right: execute suspends → check `suspendedAt` → resume with condition + payload
- Gate's conditional wires use `--condition` on `add-wire` and `--condition` on `resume-gate` — consistent API
- Payload merge behavior was exactly as documented: resume payload fields override original if conflicting

## Feature 5: Live iteration
- Worked first try: **yes**
- Total CLI commands: 8 (graph, add-piece, add-wire, execute, add-piece, add-wire, execute, stores)
- State persisted across edits: **yes** (within a server session) — live edits don't lose state. Stores reset on server restart (expected for in-memory stores).
- Guesses: **none**
- Source code reads: **none**

Notes:
- `vict graph` returned clean YAML showing all pieces, properties, and connections — very readable
- Adding a store + wire mid-session worked immediately without restart
- The wire from `summary → analytics-store` caused the store to receive data on the next execute — live topology change worked
- Adding `generate-report` handler required a server restart (handlers discovered at boot) — the brief warns about this
- After restart, analytics-store was empty (diana's data lost). Only eve's data from post-restart execution was present. This is expected but worth noting.

## Error handling
- Duplicate piece error: `{"applied":false,"errors":[{"message":"Node already exists: search-input","piece":"search-input"}]}`
- Missing target error: `{"applied":false,"errors":[{"message":"Edge source node not found: nonexistent"},{"message":"Edge target node not found: ghost"}]}`
- Trace non-existent error: `{"pieceId":"nonexistent-piece","nodes":[],"edges":[],"error":"Piece not found: nonexistent-piece"}`
- Execute non-existent error: `{"success":false,"events":[{"event":{"type":"node-error","nodeId":"nonexistent-piece","error":"Node not found: nonexistent-piece"}}],"errors":["Node not found: nonexistent-piece"]}`
- Errors clear: **yes** — every error was specific, included the piece/field name, and told exactly what went wrong

Additional errors tested:
- Remove non-existent wire: `"No wire found from \"foo\" to \"bar\" — source node not found"`
- Remove non-existent piece: `"Node not found: nonexistent"`

All errors follow a consistent structure: `applied: false` + `errors` array with specific messages. No guessing needed.

## CLI friction ratings

| Action | Rating (1-5) | Notes |
|---|---|---|
| `vict brief` | 5 | Comprehensive: types, behaviors, connections, guide with procedures, rules, pitfalls. Everything needed. |
| `vict add-piece` | 5 | Clear args, clear response. `--does`, `--handler`, `--behavior`, `--kind`, `--field` all intuitive. |
| `--behavior` JSON | 4 | Works fine with single quotes in bash. Could be slightly awkward if JSON has single quotes. |
| `--payload` JSON | 5 | Straightforward. Also supports stdin piping. |
| Reading JSON output | 4 | Structured and consistent, but `vict state` is very verbose (includes full grammar). `vict pieces` and `vict stores` are better for quick checks. |
| `vict trace` + `vict event-log` | 5 | Trace shows the subgraph clearly. Event log shows every processed node in order. |
| `vict remove-wire` | 5 | Returns removed edge ID. `--cascade` on `remove-piece` is great. |
| `vict resume-gate` | 5 | `--condition` and `--payload` work exactly as documented. |

## CLI gaps

### Minor issues
1. **`vict state` is too verbose** — includes the full grammar definition (types, behaviors, connections, contracts) every time. The agent already has this from `vict brief`. A `--compact` flag or defaulting to pieces + stores + event count would be better.

2. **Edge IDs are opaque** — `__edge_0__`, `default:search-input->run-search:0` — two different formats appear. The add-wire response uses `__edge_N__` format while trace uses the full format. Not a real problem but slightly confusing.

3. **No way to see a single piece's details** — `vict pieces` lists all pieces but there's no `vict piece <id>` to see one piece's properties. Had to use `vict state` or `vict trace <id>`.

4. **Write behavior + wire warning** — The CLI correctly warned about duplicate writes, but it still applied the wire. It might be better to refuse or require a `--force` flag.

5. **Server restart needed for handlers** — Not a CLI gap per se (documented in brief), but it's the one place where the live-editing story breaks. If handlers could be hot-reloaded, the entire workflow would be zero-restart.

### Not gaps (worked well)
- `vict brief` is excellent — no need to read grammar.yaml or types.ts
- Error messages are specific and actionable
- Live graph editing preserves state (stores, gates, joins)
- `vict graph` YAML output is clean and complete
- `--cascade` on `remove-piece` is a nice safety feature

## Comparison: script-based (Phase 12) vs CLI (Phase 12.5)

| Metric | Phase 12 (scripts) | Phase 12.5 (CLI) |
|---|---|---|
| Scripts written | N/A (not in scope) | 0 (only handler .ts files, which are app code) |
| Total commands/runs | N/A | ~64 CLI commands + 4 server restarts |
| Guesses | N/A | 0 |
| Source code reads | N/A | 0 |
| Friction (subjective) | N/A | 4.5/5 |

## Verdict

**PASS** — All 5 features built using CLI commands. Zero scripts written. Zero guesses. The CLI was the agent's native interface and it worked naturally.

The `vict brief` command is the key differentiator — it provides everything an agent needs to use the framework: types, behaviors, connections, procedures, rules, and pitfalls. Combined with the consistent command structure (`add-piece`, `add-wire`, `test`, `execute`, `trace`, `resume-gate`), an agent can build complex flows without ever reading source code or documentation files.

The only area that needed a server restart was adding new handlers (TypeScript files). All other edits (pieces, wires, stores) were live. This is a good tradeoff — handler code is inherently compiled, while graph topology can be edited at runtime.
