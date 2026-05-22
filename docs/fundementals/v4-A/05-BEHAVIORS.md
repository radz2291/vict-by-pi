# Behaviors — Declarative Transforms

## What Behaviors Are

Seven built-in operations for function pieces. Declared as a `behavior` property in YAML. No handler code needed. The language module's transform processor checks for `behavior` first, falls back to handler code only for novel logic.

Behaviors are pre-registered handlers that ship with the grammar. No special code path. The processor looks up `__behavior_map` the same way it looks up `formatMessage`. One code path.

---

## The Boundary Rule

**One verb per behavior. One level of nesting. No chaining.**

If you need multiple steps → use multiple pieces. That's what the graph is for.
If you need composition, state, or branching logic → write a handler.

The grammar validates this. A behavior property with nested behaviors or multiple verbs is rejected at validation.

---

## The Seven Behaviors

### 1. map — Transform fields

Rename, copy, restructure, or compute fields.

```yaml
- id: build-receipt
  type: transform
  does: Build notification from charge result
  input: charge-result
  output: notification-request
  behavior:
    type: map
    fields:
      recipient: customer
      message: "'Order ' + orderId + ' charged $' + amount"
      channel: "'email'"
```

**Template syntax in field values:**

| Syntax | Resolves to |
|---|---|
| `customer` | Value of `customer` field from input |
| `'literal text'` | Literal string (single-quoted) |
| `'text ' + field` | String concatenation |
| `field1 + field2` | Concatenation of two fields |

### 2. call — HTTP request

Make an API call. Never hardcodes secrets.

```yaml
- id: charge-card
  type: transform
  does: Charge via Stripe
  input: charge-request
  output: charge-result
  behavior:
    type: call
    fields:
      url: "https://api.stripe.com/v1/charges"
      method: POST
      headers:
        Authorization: "'Bearer ' + {{config.STRIPE_KEY}}"
      body: payload
      timeout: 10000
```

**Secret handling:** `{{config.X}}` resolves from the runtime's environment. Not stored in the blueprint. The grammar validates at boot that `config.STRIPE_KEY` exists in the environment.

**Response:** The call behavior returns the HTTP response body as the output. If the response is an error (4xx/5xx), the behavior throws, which flows to error-output wires.

### 3. write — Write to a store

Write data to a store piece. The most common side effect.

```yaml
- id: save-message
  type: transform
  does: Save message to store
  behavior:
    type: write
    fields:
      store: messages
      intent: append        # append | replace-all | upsert | delete
```

**Intent options:**

| Intent | What it does |
|---|---|
| `append` | Add item to end of store array |
| `replace-all` | Replace entire store contents |
| `upsert` | Update if item with same `id` exists, otherwise append |
| `delete` | Remove item by `id` |

### 4. route — Branch on a field

Route signal to different wires based on a field value.

```yaml
- id: categorize-ticket
  type: transform
  does: Route ticket by category
  input: support-ticket
  output: routed-ticket
  behavior:
    type: route
    fields:
      field: category
      branches:
        billing: billing
        technical: technical
        general: general
```

The behavior reads the value of `category` from the input payload and returns `{branch: 'billing', data: payload}` (or whichever matches). The wire's `condition` property must match the branch name.

**Default branch:** Use `_` (underscore) as the catch-all:

```yaml
branches:
  billing: billing
  _: general                # anything else
```

### 5. pick — Select fields

Strip the payload down to specific fields. Useful before sending to external APIs.

```yaml
- id: strip-for-api
  type: transform
  does: Only send required fields to API
  behavior:
    type: pick
    fields:
      fields: [id, status, customer]
```

Output is a new object containing only the listed fields.

### 6. default — Fill missing fields

Provide default values for fields that might be absent.

```yaml
- id: apply-defaults
  type: transform
  does: Set defaults for pagination
  behavior:
    type: default
    fields:
      values:
        page: 1
        limit: 20
        sort: "'created_at'"
```

If the field exists in the input, it's kept. If absent, the default is applied.

### 7. template — Produce a string

Generate a human-readable string from data. The most common output operation.

```yaml
- id: format-summary
  type: transform
  does: Format order summary for display
  behavior:
    type: template
    fields:
      template: "Order {{id}}: {{status}} — ${{total}}"
```

Output is a single string. Useful for sinks that display text.

---

## How the Processor Dispatches

```ts
// In the transform processor:

async function processTransform(node, payload, ctx) {
  const piece = ctx.pieces.get(node.id);
  if (!piece) return { result: payload, targets: [] };

  let result = payload;

  // 1. Check for declarative behavior
  if (piece.properties?.behavior) {
    result = await executeBehavior(piece.properties.behavior, payload, ctx);
  }
  // 2. Fall back to handler code
  else if (piece.properties?.handler) {
    const handler = ctx.handlerRegistry.getHandler(piece.properties.handler);
    if (handler) {
      result = await handler(payload, { storeLayer: ctx.storeLayer });
    }
  }
  // 3. Passthrough

  // Enforce output contract
  if (piece.output) {
    const contract = ctx.contracts[piece.output];
    if (contract) {
      const validation = ctx.shapeChecker.validate(result, contract);
      if (!validation.valid) {
        throw new Error(
          `Behavior/handler on "${node.id}" violated output contract "${piece.output}": ` +
          validation.errors.map(e => e.message).join(', ')
        );
      }
    }
  }

  return buildTargets(node.id, result, ctx);
}
```

**The priority:** `behavior` → `handler` → passthrough. If both `behavior` and `handler` are set, `behavior` wins. The grammar should validate mutual exclusivity, but the processor has a clear fallback.

---

## How Behaviors Are Implemented

Each behavior is a pre-registered handler in the language module:

```ts
// behaviors.ts

export const BEHAVIOR_HANDLERS: Record<string, BehaviorHandler> = {
  map: executeMap,
  call: executeCall,
  write: executeWrite,
  route: executeRoute,
  pick: executePick,
  default: executeDefault,
  template: executeTemplate,
};

async function executeMap(behavior: BehaviorConfig, payload: any, ctx: LanguageContext): Promise<any> {
  const result: Record<string, any> = {};
  for (const [key, expression] of Object.entries(behavior.fields)) {
    result[key] = resolveExpression(expression, payload, ctx);
  }
  return result;
}

async function executeCall(behavior: BehaviorConfig, payload: any, ctx: LanguageContext): Promise<any> {
  const { url, method, headers, body, timeout } = behavior.fields;

  // Resolve config references in headers
  const resolvedHeaders: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers ?? {})) {
    resolvedHeaders[key] = resolveConfigReferences(value, ctx.config);
  }

  const response = await fetch(url, {
    method: method ?? 'GET',
    headers: resolvedHeaders,
    body: method !== 'GET' ? JSON.stringify(resolveExpression(body, payload, ctx)) : undefined,
    signal: timeout ? AbortSignal.timeout(timeout) : undefined,
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${await response.text()}`);
  }

  return response.json();
}

async function executeWrite(behavior: BehaviorConfig, payload: any, ctx: LanguageContext): Promise<any> {
  const { store, intent } = behavior.fields;
  switch (intent) {
    case 'append':    ctx.storeLayer.write(store, payload); break;
    case 'replace-all': ctx.storeLayer.setAll(store, Array.isArray(payload) ? payload : [payload]); break;
    case 'upsert':    ctx.storeLayer.write(store, payload); break; // write already upserts by id
    case 'delete':    if (payload.id) ctx.storeLayer.remove(store, payload.id); break;
  }
  return payload; // write passes through the data
}

async function executeRoute(behavior: BehaviorConfig, payload: any, ctx: LanguageContext): Promise<any> {
  const { field, branches } = behavior.fields;
  const value = payload[field];
  const branch = branches[value] ?? branches['_'] ?? value;
  return { branch, data: payload };
}

async function executePick(behavior: BehaviorConfig, payload: any, ctx: LanguageContext): Promise<any> {
  const result: Record<string, any> = {};
  for (const field of behavior.fields.fields) {
    if (field in payload) result[field] = payload[field];
  }
  return result;
}

async function executeDefault(behavior: BehaviorConfig, payload: any, ctx: LanguageContext): Promise<any> {
  const result = { ...payload };
  for (const [key, value] of Object.entries(behavior.fields.values)) {
    if (!(key in result) || result[key] === undefined) {
      result[key] = resolveExpression(value, payload, ctx);
    }
  }
  return result;
}

async function executeTemplate(behavior: BehaviorConfig, payload: any, ctx: LanguageContext): Promise<any> {
  return behavior.fields.template.replace(/\{\{(\w+)\}\}/g, (_, key) => payload[key] ?? '');
}
```

---

## Config References

The `call` behavior resolves `{{config.X}}` from the runtime's environment:

```ts
function resolveConfigReferences(value: string, config: Record<string, string>): string {
  return value.replace(/\{\{config\.(\w+)\}\}/g, (_, key) => {
    const resolved = config[key];
    if (resolved === undefined) {
      throw new Error(`Config reference {{config.${key}}} not found in environment`);
    }
    return resolved;
  });
}
```

Config values are injected at boot time from the runtime's environment. The language module receives them in the context. If a referenced config key doesn't exist, the behavior throws at execution time.

---

## What Behaviors Do NOT Do

- No chaining (use multiple pieces)
- No state between calls (use stores)
- No conditional logic beyond `route` (use handler code)
- No retry logic (use effects or handler code)
- No response transformation beyond what `map` provides (use a `map` piece after the `call` piece)

Behaviors are the fast path for the simple case. The graph is the composition tool for the complex case.
