# Route Behavior with Conditional Edges — Investigation and Fix

You are investigating and fixing a framework bug: the `route` behavior on function pieces does not deliver data through conditional `on` edges.

## Context

Multiple Phase 14 field test evaluators have reported that the `route` behavior processes correctly (grammar events show the branch name in the output), but downstream pieces connected via `on` conditional edges never receive data. Agents had to restructure flows to avoid route behavior entirely.

The `route` behavior is defined in `lang-app/grammar.yaml`:
```yaml
- name: route
  description: "Branch on a field value: send payload down different paths"
  fields:
    - name: field
      type: string
      required: true
      description: "Input field name to branch on"
    - name: branches
      type: object
      required: true
      description: "Map of field values to branch names. Use '_' as default fallback"
```

The grammar's edge property guide says:
```yaml
on:
  type: string
  description: "Makes this wire conditional. Only fires when the condition matches. Used with gates (on: responded, on: timeout) and route behavior (on: branch-name)."
```

## How Route Should Work (expected behavior)

1. A function piece with `behavior: route`, `field: "status"`, `branches: { approved: "approved", rejected: "rejected" }` receives a payload like `{ status: "approved", amount: 100 }`
2. The `executeRoute` behavior reads `payload[fields.field]` → `"approved"`, looks up `branches["approved"]` → `"approved"`
3. The function processor's `buildTargets` extracts `branch = "approved"` from the result `{ branch: "approved", data: { status: "approved", amount: 100 } }`
4. `buildTargets` filters outgoing edges: only edges with `on === "approved"` fire
5. Downstream pieces connected via `on: approved` receive the data

## How to Reproduce

Create a minimal test app:

**blueprint.yaml:**
```yaml
pieces:
  route-by-amount:
    type: function
    does: Route by amount
    behavior: route
    field: amount
    branches:
      low: cheap
      high: expensive

  cheap-handler:
    type: function
    does: Handle cheap orders
    handler: handle-cheap

  expensive-handler:
    type: function
    does: Handle expensive orders
    handler: handle-expensive

flows:
  - from: route-by-amount
    to: cheap-handler
    on: cheap

  - from: route-by-amount
    to: expensive-handler
    on: expensive

  - from: route-by-amount
    to: expensive-handler
```

**handlers/handle-cheap.ts:**
```ts
export default async function handler(input: any) {
  return { ...input, category: 'cheap' };
}
```

**handlers/handle-expensive.ts:**
```ts
export default async function handler(input: any) {
  return { ...input, category: 'expensive' };
}
```

Start the server, then execute with `{ amount: 50 }` at `route-by-amount`. Expected: only `cheap-handler` fires. Actual: neither conditional edge fires (data goes nowhere, or only the unconditional edge fires).

## Code Paths to Investigate

### 1. Route behavior execution — `lang-app/src/behaviors.ts`

The `executeRoute` function:
```ts
async function executeRoute(
  config: BehaviorConfig,
  payload: any,
  _ctx: BehaviorContext
): Promise<any> {
  const { field, branches } = config.fields;
  const value = String(payload[field]);
  const branch = branches[value] ?? branches['_'] ?? value;
  return { branch, data: payload };
}
```

Returns `{ branch: "approved", data: { status: "approved", ... } }`. This is correct.

### 2. Function processor — `lang-app/src/processors/function.ts`

The `buildTargets` function handles branch filtering:
```ts
function buildTargets(
  nodeId: string,
  result: any,
  ctx: ProcessorContext
): ProcessResult {
  const outgoing = ctx.getOutgoing(nodeId);

  let branch: string | undefined;
  let data = result;

  if (result && typeof result === 'object') {
    if (result.branch) {
      branch = result.branch;
      data = result.data;
    }
    // ...
  }

  const targets = [];
  for (const edge of outgoing) {
    if (edge.properties?.error) continue;
    if (edge.properties?.on && edge.properties.on !== branch) continue;
    // ...
    targets.push({ edgeId: edge.id, payload: data });
  }

  return { result: data, targets };
}
```

This should work — it filters by `edge.properties.on` against `branch`.

### 3. How edges get their `on` property

Two paths:
- **YAML blueprint:** `flows:` entries with `on:` property → parsed by `@vict/grammar` blueprint parser → stored as `edge.properties.on`
- **Operator/API:** `addWire` with `condition` field → maps to `edge.properties.on` (see `operator.ts` line ~493)

**Investigate both paths.** The YAML path is most likely for initial app setup. Check:
- Is `on` correctly parsed from YAML flows? Check `grammar/src/parsing/blueprint-parser.ts`
- Is `on` correctly stored on the engine edge? Check `engine/src/edge.ts`
- Is `on` correctly returned by `getOutgoing`? Check that the edge properties survive the full round-trip

### 4. The behavior property storage issue

There's a known CLI bug where `--behavior` JSON doesn't nest `field` and `branches` under `fields`. Check if the behavior config reaches `executeRoute` correctly:

- When added via YAML: `behavior: route` with `field` and `branches` as sibling properties → function processor's flat format parser should extract them
- When added via operator: `behavior` is stored as a string and `field`/`branches` are stored as node properties → same flat format path
- When added via `--behavior` JSON (before the fix): `behavior` might be stored as an object without proper nesting

Investigate whether the behavior config reaches `executeRoute` with `config.fields.field` and `config.fields.branches` properly populated. Add a test that logs or asserts the behavior config during execution.

### 5. The `on` property on edges from function pieces

Check `grammar.yaml` `validConnections` — ensure function pieces are allowed to have `on` conditional edges. The grammar might restrict `on` to only gate pieces:

```yaml
# Check if validConnections or type definitions restrict on-edges to gates only
```

### 6. Test the route behavior in isolation

Write a test in `lang-app/tests/` that:
1. Creates a function piece with `behavior: route`, `field: "status"`, `branches: { approved: "approved", rejected: "rejected" }`
2. Adds outgoing edges with `on: approved` and `on: rejected`
3. Sends a payload with `{ status: "approved" }` to the piece
4. Asserts that only the `on: approved` edge fires and the target piece receives data

This will tell you whether the route behavior works at the processor level or if the issue is in edge creation/parsing.

## Likely Root Causes (check in order)

1. **Behavior config not reaching `executeRoute`** — If `field` and `branches` aren't in `config.fields`, the route behavior returns `{ branch: undefined, data: payload }`. No branch means `buildTargets` skips ALL conditional edges (they all have `on !== undefined`). This is the most likely cause.

2. **The `on` property is lost during edge creation** — If blueprint YAML parsing or engine edge storage drops `on` properties on edges from function pieces, `getOutgoing` won't have the condition, and `buildTargets` won't filter correctly. Check `grammar/src/parsing/blueprint-parser.ts` for `on` handling.

3. **The `on` property comparison type mismatch** — `edge.properties.on` is a string from YAML, but `branch` from `executeRoute` might be a different type or format. For example, if `branches: { approved: "approved" }` maps value `"approved"` to branch name `"approved"`, but the edge has `on: "approved"`, they match. But if `branches: { approved: "approve" }` maps to `"approve"` and the edge has `on: "approved"`, they don't match.

4. **The `getOutgoing` method doesn't include `on` properties** — Check that the outgoing edges returned by `ctx.getOutgoing(nodeId)` include the `on` property in their `properties`.

5. **The delivery mode prevents branching** — If the function processor sets `deliveryMode: 'suspended'` or something other than the default sequential mode, the delivery logic might bypass `buildTargets` entirely.

## What to Fix

After identifying the root cause:

1. **Write a failing test first** — Create a test in `lang-app/tests/` that demonstrates the route behavior with conditional edges. Run it to confirm it fails.

2. **Fix the root cause** — Whether it's behavior config storage, edge property preservation, or type mismatch, fix it in the appropriate file.

3. **Run the failing test again** — Confirm it passes.

4. **Run existing tests** — `cd lang-app && npm test` — all must pass. Also run `cd engine && npm test` and `cd runtime && npm test` since edge property handling may be affected.

5. **Add a passing test** — Keep the route behavior test as a regression guard.

## Files to Check

- `lang-app/src/behaviors.ts` — `executeRoute` function
- `lang-app/src/processors/function.ts` — `buildTargets` function (branch filtering)
- `lang-app/src/module.ts` — behavior config parsing from node properties
- `grammar/src/parsing/blueprint-parser.ts` — YAML flow `on` property parsing
- `engine/src/edge.ts` — edge property storage and retrieval
- `engine/src/runtime.ts` — delivery modes (suspended, sequential)
- `agent/src/cli.ts` — `--behavior` JSON handling (known bug, may need to verify it's not the cause)
- `agent/src/operator.ts` — `addWire` condition → `on` mapping

## Constraints

- Do not change the `route` behavior's return format (`{ branch, data }`) — this is the contract
- Do not change the `on` edge property semantics — conditional edges should work for both gates and route behavior
- Do not add route-specific logic to the engine — the engine should remain type-agnostic
- The fix must work for YAML-defined edges AND operator/API-defined edges
- All existing tests must pass after the fix