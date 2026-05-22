# Contracts — The Data Shape System

## What a Contract Is

A named schema of typed fields. Declared in grammar.yaml. Enforced at every boundary: pieces declare what they accept and produce, wires declare what they carry, handlers are validated against their declared output contract.

Contracts catch "looks right, behaves wrong" problems at validation time — before the human ever sees the app.

---

## The Contract Definition

In grammar.yaml:

```yaml
contracts:
  - name: raw-order
    fields:
      - name: items
        type: array
        of: order-item
        required: true
      - name: customer
        type: string
        required: true

  - name: validated-order
    extends: raw-order
    fields:
      - name: id
        type: string
        required: true
      - name: total
        type: number
        required: true

  - name: charge-result
    fields:
      - name: transactionId
        type: string
        required: true
      - name: status
        type: string
        values: [succeeded, failed, pending]
        required: true
      - name: error
        type: string
        required: false

  - name: error-signal
    fields:
      - name: pieceId
        type: string
        required: true
      - name: error
        type: string
        required: true
      - name: payload
        type: object
        required: true
      - name: timestamp
        type: string
        required: true
```

### Field types

| Type | What it means | Constraints |
|---|---|---|
| `string` | Text | Optional `values: [...]` for enum |
| `number` | Numeric | — |
| `boolean` | True/false | — |
| `array` | Ordered list | `of: typeName` for typed elements |
| `object` | Nested structure | — |
| `ref` | Reference to another contract | `of: contractName` |

### Extends

A contract can extend another. The child inherits all parent fields and adds its own.

```
raw-order:        {items: array, customer: string}
validated-order:  {items: array, customer: string, id: string, total: number}
```

`validated-order` satisfies `raw-order` (it has all of raw-order's fields plus more). The reverse is not true.

---

## Contracts on Pieces

Every piece can declare its input and output contracts:

```yaml
pieces:
  - id: order-source
    type: source
    does: Customer submits an order
    output: raw-order              # what this piece produces

  - id: validate-order
    type: transform
    does: Validate order and add ID + total
    handler: validateOrder
    input: raw-order               # what this piece accepts
    output: validated-order         # what this piece produces

  - id: charge
    type: transform
    does: Charge the customer
    handler: chargeCustomer
    input: validated-order
    output: charge-result
```

Contracts are optional. If not declared, no shape enforcement on that piece. But recommended for any piece that carries important data.

---

## Contracts on Wires

Every wire can declare what it carries:

```yaml
connections:
  - from: order-source
    to: validate-order
    carries: raw-order

  - from: validate-order
    to: charge
    carries: validated-order
```

The wire's `carries` contract must be compatible with both the source piece's output and the target piece's input.

---

## The Validation Chain

For every wire, validation checks:

```
source piece output contract → wire carries contract → target piece input contract
```

```
order-source output: raw-order
    │
    ▼  Wire carries: raw-order
    │  ✓ raw-order is assignable to raw-order (exact match)
    │
validate-order input: raw-order
    │  ✓ Wire contract matches target input
    │
validate-order output: validated-order
    │
    ▼  Wire carries: validated-order
    │  ✓ validated-order extends raw-order (compatible)
    │
charge input: validated-order
    │  ✓ Wire contract matches target input
```

Every link checked. If any shape doesn't match, the wire is rejected.

---

## Compatibility Rules

| Source | Target | Compatible? | Why |
|---|---|---|---|
| Has all required fields of target | Expects those fields | ✓ | Consumer gets what it needs |
| Has extra fields beyond target | Only expects specific fields | ✓ | Consumer ignores extras |
| Missing a required field | Expects that field | ✗ | Consumer can't function |
| Field type differs | Expects different type | ✗ | Type mismatch |
| Extends target's contract | Target's contract | ✓ | Has everything target needs plus more |
| No contract on wire | Any | ✓ (warning) | Untyped — no enforcement but flagged |

---

## Error Examples

### Missing required field

```
Wire 'fetch-orders → charge':
  Source 'fetch-orders' outputs contract 'order-list':
    {items: array}
  Wire carries: order-list
  Target 'charge' accepts contract 'validated-order':
    {items: array, id: string, total: number}
  ✗ 'order-list' is not assignable to 'validated-order':
    Missing required fields: id, total
```

### Type mismatch

```
Wire 'format-msg → send-sms':
  Source 'format-msg' outputs contract 'formatted-message':
    {display: string}
  Target 'send-sms' accepts contract 'sms-request':
    {phone: string, body: string}
  ✗ 'formatted-message' is not assignable to 'sms-request':
    Missing required fields: phone, body
    Extra fields not in target: display
```

### Cross-language mismatch

```
Cross-language wire 'charge → send-notification':
  Source 'charge' (lang: app) outputs 'charge-result':
    {transactionId: string, status: string}
  Target 'send-notification' (lang: ai) accepts 'notification-request':
    {recipient: string, message: string}
  ✗ 'charge-result' is not assignable to 'notification-request':
    Missing required fields: recipient, message
```

---

## The error-signal Contract

Built into every grammar. No declaration needed. Automatically used when a wire has `error: true`.

```yaml
contracts:
  - name: error-signal
    fields:
      - name: pieceId
        type: string
        required: true
      - name: error
        type: string
        required: true
      - name: payload
        type: object
        required: true
      - name: timestamp
        type: string
        required: true
```

When a piece fails, the engine constructs an `error-signal` from the failure context and delivers it to any wired error handlers. No handler code needed — the engine builds the signal automatically.

---

## Contract Enforcement at Runtime

Declared contracts on pieces are enforced when handlers run:

1. Handler returns a value
2. Processor checks: does this piece have an output contract?
3. If yes: `shapeChecker.validate(result, contract)`
4. If invalid: throw error with specific field mismatches
5. Error flows to error-output wire (if wired) or stops the flow

This is the runtime correctness guarantee. The handler can't silently return the wrong shape — the language module catches it.

---

## When Contracts Are Checked

| When | Where | What |
|---|---|---|
| Blueprint loading | Engine loader (via validator) | Every wire's contract chain |
| Live edit (add wire) | Engine editor (via validator) | The new wire's contract chain |
| Handler execution | Language module processor | Handler output vs declared contract |
| `/check` endpoint | Engine loader (dry run) | Full blueprint validation |
| `/test/{id}` endpoint | Language module processor | Test output vs declared contract |

---

## Optional vs Required

Contracts are optional. A piece without contracts is a passthrough — no shape enforcement. A wire without `carries` is untyped — no contract validation.

But: orphan pieces without contracts generate a warning. The grammar's guide section should recommend contracts for any piece carrying important data.

**The pragmatic line:** Use contracts on wires that cross domain boundaries (between pieces of different types, between languages). Skip contracts on internal wires where both pieces are the same type and the shape is obvious.

---

## Contract Evolution

Contracts can evolve additively:

- **Adding an optional field:** Backward compatible. Existing pieces continue working.
- **Adding a required field:** Breaking. Existing pieces that don't provide it will fail.
- **Removing a field:** Breaking. Create a new contract name instead.
- **Changing a field type:** Breaking. Create a new contract name instead.

**The rule:** If a change breaks existing blueprints, create a new contract name. Let the old contract coexist. Blueprints migrate when ready.

---

## What Contracts Do NOT Do

- Do not validate data semantics (is "billing" a valid category? The handler decides.)
- Do not enforce constraints beyond type (min/max, pattern, regex — future extension point)
- Do not replace testing (contracts catch shape errors, not logic errors)
