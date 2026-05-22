# Phase 7 Results — Live Editing

**Date:** 2026-05-22
**Status:** ✅ Complete

---

## What Was Built

### Part A: Types — Three plug interfaces

Added to `engine/src/types.ts`:

- **`Validator`** — `validateEdge`, `validateGraph`. Asked during loading.
- **`Processor`** — `processNode`, `processError`. Asked during execution.
- **`Editor`** — `validateNodeAddition`, `validateEdgeAddition`, `validateNodeRemoval`. Asked during live edits.
- **`ProposedNode`**, **`ProposedEdge`** — shapes for proposed changes.
- **`EditResult`**, **`EditBatch`**, **`EditBatchResult`** — edit operation results.
- **`TestResult`** — piece isolation testing output.

**Key decision:** `GrammarDefinition` is NOT broken. It remains the backward-compatible combined interface. The three separate plugs (`Validator`, `Processor`, `Editor`) are opt-in — higher layers can fill them individually. `registerGrammar()` fills all three from a single `GrammarDefinition`.

### Part B: EditorSystem — Incremental validation

Created `engine/src/editor.ts`:

- **`validateNodeAddition`** — checks no duplicate ID, type is non-empty.
- **`validateEdgeAddition`** — checks source/target exist, self-loop, duplicate ID, cycle detection via forward-walk BFS.
- **`validateNodeRemoval`** — checks no connected wires (wires must be removed first).
- **`validateEdgeRemoval`** — checks edge exists, warns if removal orphans a piece.

**Cycle detection:** When adding an edge from A→B, walk forward from B's outgoing edges. If we reach A, it's a cycle. Self-loop is checked first (returns immediately with specific error).

### Part C: GraphEngine rewrite — Live editing API

Rewrote `engine/src/engine.ts`:

**New methods:**

| Method | What it does |
|---|---|
| `addNode(nodeDef)` | Validate → create node. Returns `EditResult`. |
| `removeNode(id)` | Validate (no wires) → clean up composition → delete. Returns `EditResult`. |
| `addEdge(edgeDef)` | Validate (nodes exist, no cycle) → create edge. Returns `EditResult`. |
| `removeEdge(id)` | Validate → delete edge (warns on orphan). Returns `EditResult`. |
| `edit(batch)` | Atomic batch: validate ALL first, apply ALL if clean. Returns `EditBatchResult`. |
| `test(nodeId, payload)` | Piece isolation testing. No traversal, no mutation, no events. Returns `TestResult`. |
| `setValidator(validator)` | Plug the validator independently. |
| `setProcessor(processor)` | Plug the processor independently. |
| `setEditor(editor)` | Plug the editor independently. |

**All existing methods preserved:** `load()`, `inject()`, `getNode()`, `getEdge()`, `getAllNodes()`, `getAllEdges()`, `getOutgoing()`, `getIncoming()`, `describe()`, `check()`, event log methods.

### Part D: State preservation

| State | Survives edits? | How |
|---|---|---|
| Store contents | ✓ | Engine never touches stores |
| Gate pending signals | ✓ | Suspensions live in Runtime, not affected by node/edge changes |
| Join partial collections | ✓ | Collectors live in Runtime |
| Event log | ✓ | Append-only, never cleared by edits |
| Active flow | ✓ | Edits don't interrupt running delivery |

**Refused operations:**

| Attempt | Error |
|---|---|
| Remove node with connected wires | "remove wires first" |
| Add edge that creates a cycle | "forward-only signal flow required" |
| Self-loop | "Self-loop not allowed" |
| Batch with one invalid item | Nothing applies (atomic) |

### Part E: Piece isolation testing

`test(nodeId, payload)`:

1. Looks up the node
2. Calls the processor directly
3. Wraps in try/catch
4. Returns `{ pieceId, output, targets, contract, sideEffects: false, duration }`
5. No events emitted. No graph traversal. No state mutation.

Contract validation: basic check — if node declares an `output` contract but produces null/undefined, reports failure. Language modules do deeper enforcement.

### Part F: Batch editing

`edit(batch)`:

**Validation phase:** Validates every addition and removal. Tracks:
- Virtually added nodes (for edge cross-references within the batch)
- Virtually removed edges (so node removal validation can account for edges removed in the same batch)

**Application phase (only if ALL valid):**
1. Remove edges first
2. Remove nodes second
3. Add nodes first
4. Add edges second

---

## Test Counts

### Before Phase 7

| Package | Tests |
|---|---|
| engine | 137 |
| **Total** | **554** |

### After Phase 7

| Package | Tests | Change |
|---|---|---|
| engine | 162 | +25 (editor) |
| **Total** | **579** | **+25** |

All 579 tests pass. Zero existing tests broken.

---

## New Files

| File | Purpose |
|---|---|
| `engine/src/editor.ts` | EditorSystem — validation-only, no mutations |
| `engine/tests/editor.test.ts` | 25 tests covering all live editing operations |

## Modified Files

| File | What changed |
|---|---|
| `engine/src/types.ts` | Added Validator, Processor, Editor, ProposedNode, ProposedEdge, EditResult, EditBatch, EditBatchResult, TestResult interfaces |
| `engine/src/engine.ts` | Complete rewrite: 3-plug architecture, live editing API, test() method, batch editing |
| `engine/src/index.ts` | Exported new types |

---

## Key Design Decisions

1. **GrammarDefinition is NOT broken.** The legacy combined interface continues to work. `registerGrammar()` fills all three plugs from a single object. New consumers can fill plugs individually.

2. **EditorSystem is validation-only.** It never mutates the graph. The engine facade handles mutations after validation passes. Clean separation.

3. **Batch editing is atomic with virtual state tracking.** During validation, the batch tracks nodes that will be added and edges that will be removed, so cross-references within the batch work correctly.

4. **Cycle detection uses forward-walk BFS.** When adding A→B, walk from B forward. If you reach A, it's a cycle. O(V+E) worst case, but edges are small in typical graphs.

5. **Self-loop is checked before cycle detection.** Returns a specific error message. Cycle detection would also catch it, but the specific message is more helpful.

6. **Orphan warnings don't block removal.** Removing an edge that leaves a piece with no incoming wires is allowed — it produces a warning, not an error. The graph may be temporarily inconsistent during multi-step edits.

7. **test() is pure evaluation.** No side effects. Guaranteed by design: no events, no store writes, no delivery. Processors can still do whatever they do internally (the engine doesn't sandbox), but the engine itself guarantees no graph-level side effects.

---

## What's NOT Done (Future Phases)

- **Gateway endpoints for live editing** — `POST /edit`, `POST /test` — Phase 8+
- **Runtime wiring of Editor plug** — `runtime/src/runtime.ts` doesn't call `setEditor()` yet during boot
- **Grammar-level editor implementations** — `app-flow`, `pi-service`, `layout` don't implement `Editor` interface yet
- **Mid-processing node removal protection** — Currently engine checks for wires but doesn't check if the node is mid-delivery. The `Runtime.isRunning()` method exists but `removeNode` doesn't use it.
- **Store node protection** — No check for removing a store node that has data. The engine doesn't know about store contents.
- **Undo/redo** — Not implemented. Edit operations are one-directional.
