// ============================================================
// BEHAVIORS TEST — Seven built-in transforms
// ============================================================

import { describe, it, expect, vi } from 'vitest';
import {
  executeBehavior,
  BEHAVIOR_HANDLERS,
  resolveExpression,
  resolveConfigReferences,
} from '../src/behaviors.js';
import type { BehaviorConfig, BehaviorContext } from '../src/behaviors.js';
import type { StateManager, IDataStore } from '../src/types.js';

// ── Helpers ─────────────────────────────────────────────────

function makeStateManager(): StateManager {
  const stores = new Map<string, any[]>();
  return {
    read: (id: string) => stores.get(id) ?? [],
    write: (id: string, data: any) => {
      const arr = stores.get(id) ?? [];
      arr.push(data);
      stores.set(id, arr);
    },
    remove: (id: string, itemId: string) => {
      const arr = stores.get(id) ?? [];
      stores.set(id, arr.filter(item => item.id !== itemId));
    },
    clear: (id: string) => stores.set(id, []),
    update: (id: string, itemId: string, changes: any) => {
      const arr = stores.get(id) ?? [];
      const idx = arr.findIndex(item => item.id === itemId);
      if (idx >= 0) arr[idx] = { ...arr[idx], ...changes };
    },
    setAll: (id: string, items: any[]) => stores.set(id, items),
    getStore: (id: string): IDataStore<any[]> | undefined => undefined,
    init: () => {},
    executeWriteIntent: () => {},
  };
}

function makeCtx(overrides?: Partial<BehaviorContext>): BehaviorContext {
  return {
    stateManager: makeStateManager(),
    config: {},
    ...overrides,
  };
}

// ── Expression Resolution ───────────────────────────────────

describe('resolveExpression', () => {
  it('bare word → field from payload', () => {
    expect(resolveExpression('customer', { customer: 'Alice' })).toBe('Alice');
  });

  it('missing field → undefined', () => {
    expect(resolveExpression('missing', { other: 1 })).toBeUndefined();
  });

  it('single-quoted literal', () => {
    expect(resolveExpression("'hello world'", {})).toBe('hello world');
  });

  it('concatenation with +', () => {
    const result = resolveExpression("'Order ' + orderId + ' charged $' + amount", {
      orderId: 'ABC',
      amount: '99',
    });
    expect(result).toBe('Order ABC charged $99');
  });

  it('template syntax {{field}}', () => {
    expect(resolveExpression('{{text}} — {{sender}}', { text: 'Hello', sender: 'Alice' }))
      .toBe('Hello — Alice');
  });

  it('non-string passes through', () => {
    expect(resolveExpression(42, {})).toBe(42);
    expect(resolveExpression(true, {})).toBe(true);
    expect(resolveExpression({ key: 'val' }, {})).toEqual({ key: 'val' });
  });

  it('field reference + literal concatenation', () => {
    expect(resolveExpression("field1 + ' and ' + field2", { field1: 'A', field2: 'B' }))
      .toBe('A and B');
  });

  it('missing field in concatenation → empty string', () => {
    expect(resolveExpression("'prefix: ' + missing", {})).toBe('prefix: ');
  });

  it('dot-notation template {{nested.field}} resolves nested payload', () => {
    expect(resolveExpression('{{user.email}}', { user: { email: 'alice@example.com' } }))
      .toBe('alice@example.com');
  });

  it('dot-notation template with surrounding text', () => {
    expect(resolveExpression('Hello {{user.name}}!', { user: { name: 'Bob' } }))
      .toBe('Hello Bob!');
  });

  it('dot-notation template in concatenation', () => {
    expect(resolveExpression("'User: ' + {{user.id}}", { user: { id: 'alice-uuid' } }))
      .toBe('User: alice-uuid');
  });

  it('deeply nested dot-notation template', () => {
    expect(resolveExpression('{{a.b.c}}', { a: { b: { c: 'deep' } } }))
      .toBe('deep');
  });

  it('missing nested field → empty string in template', () => {
    expect(resolveExpression('{{user.missing}}', { user: { name: 'Alice' } }))
      .toBe('');
  });
});

// ── Config Reference Resolution ─────────────────────────────

describe('resolveConfigReferences', () => {
  it('resolves {{config.X}} from config map', () => {
    expect(resolveConfigReferences('Bearer {{config.API_KEY}}', { API_KEY: 'secret123' }))
      .toBe('Bearer secret123');
  });

  it('throws on missing config key', () => {
    expect(() => resolveConfigReferences('{{config.MISSING}}', {}))
      .toThrow('Config reference {{config.MISSING}} not found');
  });

  it('no config references → returns as-is', () => {
    expect(resolveConfigReferences('plain text', { KEY: 'val' }))
      .toBe('plain text');
  });

  it('multiple config references', () => {
    expect(resolveConfigReferences('{{config.A}}-{{config.B}}', { A: 'x', B: 'y' }))
      .toBe('x-y');
  });
});

// ── 1. map ──────────────────────────────────────────────────

describe('map behavior', () => {
  it('maps field references', async () => {
    const config: BehaviorConfig = {
      type: 'map',
      fields: { recipient: 'customer', subject: 'topic' },
    };

    const result = await executeBehavior(config, { customer: 'Alice', topic: 'Hello' }, makeCtx());
    expect(result).toEqual({ recipient: 'Alice', subject: 'Hello' });
  });

  it('maps with literal values', async () => {
    const config: BehaviorConfig = {
      type: 'map',
      fields: { channel: "'email'", priority: "'high'" },
    };

    const result = await executeBehavior(config, {}, makeCtx());
    expect(result).toEqual({ channel: 'email', priority: 'high' });
  });

  it('maps with concatenation', async () => {
    const config: BehaviorConfig = {
      type: 'map',
      fields: { message: "'Order ' + orderId + ' charged $' + amount" },
    };

    const result = await executeBehavior(config, { orderId: '123', amount: '50' }, makeCtx());
    expect(result).toEqual({ message: 'Order 123 charged $50' });
  });

  it('maps with template syntax', async () => {
    const config: BehaviorConfig = {
      type: 'map',
      fields: { display: '{{text}} — {{sender}}' },
    };

    const result = await executeBehavior(config, { text: 'Hi', sender: 'Bob' }, makeCtx());
    expect(result).toEqual({ display: 'Hi — Bob' });
  });

  it('missing field returns undefined in map', async () => {
    const config: BehaviorConfig = {
      type: 'map',
      fields: { name: 'nonexistent' },
    };

    const result = await executeBehavior(config, {}, makeCtx());
    expect(result).toEqual({ name: undefined });
  });

  it('resolves dot-notation template in map fields', async () => {
    const config: BehaviorConfig = {
      type: 'map',
      fields: { email: '{{user.email}}', name: '{{user.name}}' },
    };

    const result = await executeBehavior(
      config,
      { user: { email: 'alice@example.com', name: 'Alice' } },
      makeCtx()
    );
    expect(result).toEqual({ email: 'alice@example.com', name: 'Alice' });
  });

  it('non-string values pass through', async () => {
    const config: BehaviorConfig = {
      type: 'map',
      fields: { count: 42, active: true },
    };

    const result = await executeBehavior(config, {}, makeCtx());
    expect(result).toEqual({ count: 42, active: true });
  });
});

// ── 2. call ─────────────────────────────────────────────────

describe('call behavior', () => {
  it('makes successful request and returns body', async () => {
    const config: BehaviorConfig = {
      type: 'call',
      fields: {
        url: 'https://api.example.com/data',
        method: 'GET',
      },
    };

    // Mock fetch
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 1, status: 'ok' }),
    });

    const result = await executeBehavior(config, {}, makeCtx());
    expect(result).toEqual({ id: 1, status: 'ok' });

    globalThis.fetch = originalFetch;
  });

  it('throws on non-2xx status', async () => {
    const config: BehaviorConfig = {
      type: 'call',
      fields: {
        url: 'https://api.example.com/fail',
        method: 'GET',
      },
    };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: () => Promise.resolve('Internal Server Error'),
    });

    await expect(executeBehavior(config, {}, makeCtx())).rejects.toThrow('HTTP 500');

    globalThis.fetch = originalFetch;
  });

  it('resolves config references in headers', async () => {
    const config: BehaviorConfig = {
      type: 'call',
      fields: {
        url: 'https://api.example.com/data',
        method: 'POST',
        headers: { Authorization: "'Bearer ' + {{config.API_KEY}}" },
        body: 'payload',
      },
    };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ success: true }),
    });

    const ctx = makeCtx({ config: { API_KEY: 'secret123' } });
    await executeBehavior(config, { payload: { data: 'test' } }, ctx);

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.example.com/data',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer secret123' }),
      })
    );

    globalThis.fetch = originalFetch;
  });

  it('resolves body expression from payload', async () => {
    const config: BehaviorConfig = {
      type: 'call',
      fields: {
        url: 'https://api.example.com/submit',
        method: 'POST',
        body: 'orderData',
      },
    };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ ok: true }),
    });

    await executeBehavior(config, { orderData: { id: 1 } }, makeCtx());

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.example.com/submit',
      expect.objectContaining({
        body: JSON.stringify({ id: 1 }),
      })
    );

    globalThis.fetch = originalFetch;
  });

  it('forwards entire payload as JSON body when no body field configured', async () => {
    const config: BehaviorConfig = {
      type: 'call',
      fields: {
        url: 'https://api.example.com/submit',
        method: 'POST',
      },
    };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ ok: true }),
    });

    const payload = { name: 'Alice', action: 'create' };
    await executeBehavior(config, payload, makeCtx());

    // Payload should be forwarded as JSON body
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.example.com/submit',
      expect.objectContaining({
        body: JSON.stringify(payload),
      })
    );

    globalThis.fetch = originalFetch;
  });

  it('sets Content-Type: application/json for POST requests', async () => {
    const config: BehaviorConfig = {
      type: 'call',
      fields: {
        url: 'https://api.example.com/submit',
        method: 'POST',
      },
    };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ ok: true }),
    });

    await executeBehavior(config, { data: 'test' }, makeCtx());

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.example.com/submit',
      expect.objectContaining({
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
      })
    );

    globalThis.fetch = originalFetch;
  });

  it('merges configured headers with default Content-Type', async () => {
    const config: BehaviorConfig = {
      type: 'call',
      fields: {
        url: 'https://api.example.com/submit',
        method: 'POST',
        headers: { Authorization: 'Bearer token123' },
      },
    };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ ok: true }),
    });

    await executeBehavior(config, { data: 'test' }, makeCtx());

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.example.com/submit',
      expect.objectContaining({
        headers: {
          Authorization: 'Bearer token123',
          'Content-Type': 'application/json',
        },
      })
    );

    globalThis.fetch = originalFetch;
  });

  it('does not send body for GET requests', async () => {
    const config: BehaviorConfig = {
      type: 'call',
      fields: {
        url: 'https://api.example.com/data',
        method: 'GET',
      },
    };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ ok: true }),
    });

    await executeBehavior(config, { name: 'Alice' }, makeCtx());

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.example.com/data',
      expect.objectContaining({
        method: 'GET',
        body: undefined,
      })
    );

    globalThis.fetch = originalFetch;
  });
});

describe('write behavior', () => {
  it('append adds item to store', async () => {
    const stateManager = makeStateManager();
    stateManager.write('messages', { id: 1, text: 'existing' });

    const config: BehaviorConfig = {
      type: 'write',
      fields: { store: 'messages', intent: 'append' },
    };

    const result = await executeBehavior(
      config,
      { id: 2, text: 'new' },
      makeCtx({ stateManager })
    );

    // Returns payload unchanged (passthrough)
    expect(result).toEqual({ id: 2, text: 'new' });
    expect(stateManager.read('messages')).toHaveLength(2);
  });

  it('replace-all replaces store contents', async () => {
    const stateManager = makeStateManager();
    stateManager.write('messages', { id: 1, text: 'old' });

    const config: BehaviorConfig = {
      type: 'write',
      fields: { store: 'messages', intent: 'replace-all' },
    };

    await executeBehavior(
      config,
      [{ id: 2, text: 'new' }],
      makeCtx({ stateManager })
    );

    expect(stateManager.read('messages')).toEqual([{ id: 2, text: 'new' }]);
  });

  it('upsert updates existing item', async () => {
    const stateManager = makeStateManager();
    stateManager.write('items', { id: 'a', name: 'old' });

    const config: BehaviorConfig = {
      type: 'write',
      fields: { store: 'items', intent: 'upsert' },
    };

    await executeBehavior(
      config,
      { id: 'a', name: 'updated' },
      makeCtx({ stateManager })
    );

    const items = stateManager.read('items');
    expect(items).toHaveLength(1);
    expect(items[0].name).toBe('updated');
  });

  it('upsert appends when item does not exist', async () => {
    const stateManager = makeStateManager();

    const config: BehaviorConfig = {
      type: 'write',
      fields: { store: 'items', intent: 'upsert' },
    };

    await executeBehavior(
      config,
      { id: 'a', name: 'new' },
      makeCtx({ stateManager })
    );

    const items = stateManager.read('items');
    expect(items).toHaveLength(1);
    expect(items[0].name).toBe('new');
  });

  it('delete removes item by id', async () => {
    const stateManager = makeStateManager();
    stateManager.write('items', { id: 'a', name: 'keep' });
    stateManager.write('items', { id: 'b', name: 'delete' });

    const config: BehaviorConfig = {
      type: 'write',
      fields: { store: 'items', intent: 'delete' },
    };

    await executeBehavior(
      config,
      { id: 'b' },
      makeCtx({ stateManager })
    );

    const items = stateManager.read('items');
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe('a');
  });

  it('passthrough works — write returns input unchanged', async () => {
    const stateManager = makeStateManager();
    const payload = { id: 1, text: 'hello' };

    const config: BehaviorConfig = {
      type: 'write',
      fields: { store: 'messages', intent: 'append' },
    };

    const result = await executeBehavior(config, payload, makeCtx({ stateManager }));
    expect(result).toBe(payload);
  });

  it('throws on unknown intent', async () => {
    const config: BehaviorConfig = {
      type: 'write',
      fields: { store: 'messages', intent: 'invalid' },
    };

    await expect(executeBehavior(config, {}, makeCtx())).rejects.toThrow('Unknown write intent');
  });
});

// ── 4. route ────────────────────────────────────────────────

describe('route behavior', () => {
  it('matching branch returns correct branch name and data', async () => {
    const config: BehaviorConfig = {
      type: 'route',
      fields: {
        field: 'category',
        branches: { billing: 'finance', technical: 'engineering', general: 'support' },
      },
    };

    const result = await executeBehavior(
      config,
      { category: 'billing', text: 'My bill is wrong' },
      makeCtx()
    );

    expect(result).toEqual({
      branch: 'finance',
      data: { category: 'billing', text: 'My bill is wrong' },
    });
  });

  it('non-matching falls to default underscore', async () => {
    const config: BehaviorConfig = {
      type: 'route',
      fields: {
        field: 'category',
        branches: { billing: 'finance', _: 'general' },
      },
    };

    const result = await executeBehavior(
      config,
      { category: 'unknown', text: 'Help' },
      makeCtx()
    );

    expect(result.branch).toBe('general');
  });

  it('no default and no match → returns raw value as branch', async () => {
    const config: BehaviorConfig = {
      type: 'route',
      fields: {
        field: 'status',
        branches: { ok: 'success' },
      },
    };

    const result = await executeBehavior(
      config,
      { status: 'pending', text: 'Waiting' },
      makeCtx()
    );

    expect(result.branch).toBe('pending');
  });

  it('throws when field is missing from config', async () => {
    const config: BehaviorConfig = {
      type: 'route',
      fields: {
        branches: { ok: 'success' },
      },
    };

    await expect(
      executeBehavior(config, { status: 'ok' }, makeCtx())
    ).rejects.toThrow(/requires a 'field' property/);
  });

  it('throws when branches is missing from config', async () => {
    const config: BehaviorConfig = {
      type: 'route',
      fields: {
        field: 'status',
      },
    };

    await expect(
      executeBehavior(config, { status: 'ok' }, makeCtx())
    ).rejects.toThrow(/requires a 'branches' object/);
  });

  it('throws when field value is not in payload', async () => {
    const config: BehaviorConfig = {
      type: 'route',
      fields: {
        field: 'category',
        branches: { billing: 'finance' },
      },
    };

    await expect(
      executeBehavior(config, { status: 'ok' }, makeCtx())
    ).rejects.toThrow(/field 'category' not found in payload/);
  });

  it('handles empty-string branch value', async () => {
    // Edge case: branch resolves to empty string
    const config: BehaviorConfig = {
      type: 'route',
      fields: {
        field: 'status',
        branches: { '': 'empty-branch' },
      },
    };

    const result = await executeBehavior(
      config,
      { status: '', text: 'empty status' },
      makeCtx()
    );

    expect(result.branch).toBe('empty-branch');
  });
});

// ── 5. pick ─────────────────────────────────────────────────

describe('pick behavior', () => {
  it('present fields included, absent fields omitted', async () => {
    const config: BehaviorConfig = {
      type: 'pick',
      fields: { fields: ['id', 'status', 'customer'] },
    };

    const result = await executeBehavior(
      config,
      { id: 1, status: 'ok', customer: 'Alice', extra: 'removed' },
      makeCtx()
    );

    expect(result).toEqual({ id: 1, status: 'ok', customer: 'Alice' });
  });

  it('absent fields omitted from result', async () => {
    const config: BehaviorConfig = {
      type: 'pick',
      fields: { fields: ['id', 'missing'] },
    };

    const result = await executeBehavior(
      config,
      { id: 1, status: 'ok' },
      makeCtx()
    );

    expect(result).toEqual({ id: 1 });
  });

  it('empty list returns empty object', async () => {
    const config: BehaviorConfig = {
      type: 'pick',
      fields: { fields: [] },
    };

    const result = await executeBehavior(config, { id: 1 }, makeCtx());
    expect(result).toEqual({});
  });
});

// ── 6. default ──────────────────────────────────────────────

describe('default behavior', () => {
  it('absent field gets default', async () => {
    const config: BehaviorConfig = {
      type: 'default',
      fields: { values: { page: 1, limit: 20, sort: "'created_at'" } },
    };

    const result = await executeBehavior(config, {}, makeCtx());
    expect(result).toEqual({ page: 1, limit: 20, sort: 'created_at' });
  });

  it('present field keeps its value', async () => {
    const config: BehaviorConfig = {
      type: 'default',
      fields: { values: { page: 1, limit: 20 } },
    };

    const result = await executeBehavior(config, { page: 5 }, makeCtx());
    expect(result).toEqual({ page: 5, limit: 20 });
  });

  it('undefined field gets default', async () => {
    const config: BehaviorConfig = {
      type: 'default',
      fields: { values: { name: "'unknown'" } },
    };

    const result = await executeBehavior(config, { name: undefined }, makeCtx());
    expect(result).toEqual({ name: 'unknown' });
  });
});

// ── 7. template ─────────────────────────────────────────────

describe('template behavior', () => {
  it('field references resolve', async () => {
    const config: BehaviorConfig = {
      type: 'template',
      fields: { template: 'Order {{id}}: {{status}}' },
    };

    const result = await executeBehavior(
      config,
      { id: 'ABC123', status: 'shipped' },
      makeCtx()
    );

    expect(result).toBe('Order ABC123: shipped');
  });

  it('missing fields become empty string', async () => {
    const config: BehaviorConfig = {
      type: 'template',
      fields: { template: 'Hello {{name}}, your order {{id}} is ready' },
    };

    const result = await executeBehavior(config, { name: 'Alice' }, makeCtx());
    expect(result).toBe('Hello Alice, your order  is ready');
  });

  it('no references returns literal', async () => {
    const config: BehaviorConfig = {
      type: 'template',
      fields: { template: 'No variables here' },
    };

    const result = await executeBehavior(config, {}, makeCtx());
    expect(result).toBe('No variables here');
  });

  it('numeric field resolves to string', async () => {
    const config: BehaviorConfig = {
      type: 'template',
      fields: { template: 'Total: ${{amount}}' },
    };

    const result = await executeBehavior(config, { amount: 42.5 }, makeCtx());
    expect(result).toBe('Total: $42.5');
  });
});

// ── Unknown behavior ────────────────────────────────────────

describe('unknown behavior type', () => {
  it('throws on unknown behavior type', async () => {
    const config: BehaviorConfig = { type: 'nonexistent', fields: {} };
    await expect(executeBehavior(config, {}, makeCtx())).rejects.toThrow(
      'Unknown behavior type: "nonexistent"'
    );
  });
});

// ── Behavior Registry ───────────────────────────────────────

describe('BEHAVIOR_HANDLERS registry', () => {
  it('has all seven behaviors', () => {
    const names = Object.keys(BEHAVIOR_HANDLERS);
    expect(names.sort()).toEqual(['call', 'default', 'map', 'pick', 'route', 'template', 'write']);
  });

  it('each handler is a function', () => {
    for (const [name, handler] of Object.entries(BEHAVIOR_HANDLERS)) {
      expect(typeof handler, `Behavior "${name}" should be a function`).toBe('function');
    }
  });
});

// ── Integration: Function Processor ─────────────────────────

describe('function processor integration with behaviors', () => {
  it('function piece with behavior property → behavior executes', async () => {
    const { processFunction } = await import('../src/processors/function.js');

    const piece = {
      id: 'transform-msg',
      type: 'function',
      does: 'Transform message',
      properties: {
        behavior: {
          type: 'map',
          fields: { display: "'MSG: ' + text" },
        },
      },
    };

    const ctx = {
      pieces: new Map([['transform-msg', piece]]),
      flows: new Map(),
      effects: new Map(),
      stateManager: makeStateManager(),
      handlerRegistry: {
        getHandler: () => undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
      effectRunner: {
        runPreEffects: async () => null,
        checkCache: () => null,
        storeCache: () => {},
        runErrorEffect: async () => {},
        hasLoadingEffect: () => false,
        hasCachingEffect: () => false,
      },
      getOutgoing: () => [],
      emitEvent: () => {},
      executionFlow: null,
    };

    const result = await processFunction(
      { id: 'transform-msg', type: 'function', properties: {}, children: [], parent: null },
      { text: 'Hello' },
      ctx as any
    );

    expect(result.result).toEqual({ display: 'MSG: Hello' });
  });

  it('function piece with handler property → handler executes, behavior NOT checked', async () => {
    const { processFunction } = await import('../src/processors/function.js');

    const handlerFn = vi.fn().mockResolvedValue({ processed: true });

    const piece = {
      id: 'run-handler',
      type: 'function',
      does: 'Run handler',
      properties: { handler: 'myHandler' },
    };

    const ctx = {
      pieces: new Map([['run-handler', piece]]),
      flows: new Map(),
      effects: new Map(),
      stateManager: makeStateManager(),
      handlerRegistry: {
        getHandler: (name: string) => name === 'myHandler' ? handlerFn : undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
      effectRunner: {
        runPreEffects: async () => null,
        checkCache: () => null,
        storeCache: () => {},
        runErrorEffect: async () => {},
        hasLoadingEffect: () => false,
        hasCachingEffect: () => false,
      },
      getOutgoing: () => [],
      emitEvent: () => {},
      executionFlow: null,
    };

    const result = await processFunction(
      { id: 'run-handler', type: 'function', properties: {}, children: [], parent: null },
      { input: 'data' },
      ctx as any
    );

    expect(handlerFn).toHaveBeenCalledOnce();
    expect(result.result).toEqual({ processed: true });
  });

  it('function piece with neither → passthrough', async () => {
    const { processFunction } = await import('../src/processors/function.js');

    const piece = {
      id: 'passthrough',
      type: 'function',
      does: 'Pass through',
      properties: {},
    };

    const ctx = {
      pieces: new Map([['passthrough', piece]]),
      flows: new Map(),
      effects: new Map(),
      stateManager: makeStateManager(),
      handlerRegistry: {
        getHandler: () => undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
      effectRunner: {
        runPreEffects: async () => null,
        checkCache: () => null,
        storeCache: () => {},
        runErrorEffect: async () => {},
        hasLoadingEffect: () => false,
        hasCachingEffect: () => false,
      },
      getOutgoing: () => [],
      emitEvent: () => {},
      executionFlow: null,
    };

    const result = await processFunction(
      { id: 'passthrough', type: 'function', properties: {}, children: [], parent: null },
      { original: 'data' },
      ctx as any
    );

    expect(result.result).toEqual({ original: 'data' });
  });

  it('function piece with behavior AND handler → behavior wins', async () => {
    const { processFunction } = await import('../src/processors/function.js');

    const handlerFn = vi.fn().mockResolvedValue({ handler: 'result' });

    const piece = {
      id: 'both',
      type: 'function',
      does: 'Has both',
      properties: {
        behavior: {
          type: 'template',
          fields: { template: 'Behavior wins: {{value}}' },
        },
        handler: 'shouldNotRun',
      },
    };

    const ctx = {
      pieces: new Map([['both', piece]]),
      flows: new Map(),
      effects: new Map(),
      stateManager: makeStateManager(),
      handlerRegistry: {
        getHandler: (name: string) => name === 'shouldNotRun' ? handlerFn : undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
      effectRunner: {
        runPreEffects: async () => null,
        checkCache: () => null,
        storeCache: () => {},
        runErrorEffect: async () => {},
        hasLoadingEffect: () => false,
        hasCachingEffect: () => false,
      },
      getOutgoing: () => [],
      emitEvent: () => {},
      executionFlow: null,
    };

    const result = await processFunction(
      { id: 'both', type: 'function', properties: {}, children: [], parent: null },
      { value: 'yes' },
      ctx as any
    );

    // Behavior executed, handler NOT called
    expect(handlerFn).not.toHaveBeenCalled();
    expect(result.result).toBe('Behavior wins: yes');
  });

  it('function piece with behavior AND output contract → contract validated', async () => {
    const { processFunction } = await import('../src/processors/function.js');
    const { ShapeChecker } = await import('@vict/engine');

    const piece = {
      id: 'contract-test',
      type: 'function',
      does: 'Test contract',
      output: 'test-contract',
      properties: {
        behavior: {
          type: 'map',
          fields: { name: 'user' },
        },
      },
    };

    const contracts = new Map();
    contracts.set('test-contract', {
      name: 'test-contract',
      fields: [
        { name: 'name', type: 'string', required: true },
      ],
    });

    const ctx = {
      pieces: new Map([['contract-test', piece]]),
      flows: new Map(),
      effects: new Map(),
      stateManager: makeStateManager(),
      handlerRegistry: {
        getHandler: () => undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
      effectRunner: {
        runPreEffects: async () => null,
        checkCache: () => null,
        storeCache: () => {},
        runErrorEffect: async () => {},
        hasLoadingEffect: () => false,
        hasCachingEffect: () => false,
      },
      getOutgoing: () => [],
      emitEvent: () => {},
      executionFlow: null,
      contracts,
    };

    const result = await processFunction(
      { id: 'contract-test', type: 'function', properties: {}, children: [], parent: null },
      { user: 'Alice' },
      ctx as any
    );

    // Should succeed — behavior output { name: 'Alice' } satisfies contract
    expect(result.result).toEqual({ name: 'Alice' });
  });

  it('function piece with behavior that violates output contract → throws', async () => {
    const { processFunction } = await import('../src/processors/function.js');

    const piece = {
      id: 'contract-fail',
      type: 'function',
      does: 'Fail contract',
      output: 'strict-contract',
      properties: {
        behavior: {
          type: 'pick',
          fields: { fields: ['onlyThis'] },
        },
      },
    };

    const contracts = new Map();
    contracts.set('strict-contract', {
      name: 'strict-contract',
      fields: [
        { name: 'required', type: 'string', required: true },
      ],
    });

    const ctx = {
      pieces: new Map([['contract-fail', piece]]),
      flows: new Map(),
      effects: new Map(),
      stateManager: makeStateManager(),
      handlerRegistry: {
        getHandler: () => undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
      effectRunner: {
        runPreEffects: async () => null,
        checkCache: () => null,
        storeCache: () => {},
        runErrorEffect: async () => {},
        hasLoadingEffect: () => false,
        hasCachingEffect: () => false,
      },
      getOutgoing: () => [],
      emitEvent: () => {},
      executionFlow: null,
      contracts,
    };

    await expect(
      processFunction(
        { id: 'contract-fail', type: 'function', properties: {}, children: [], parent: null },
        { onlyThis: 'data' },
        ctx as any
      )
    ).rejects.toThrow('violated output contract "strict-contract"');
  });
});

// ── Flat-string behavior format (YAML/operator storage) ──────
//
// When behavior is stored as a string ("call", "write", etc.)
// and fields are flattened into properties alongside it.
// This is how the operator and YAML parser store behaviors.

describe('function processor with flat-string behavior format', () => {
  it('executes a function piece with flat behavior: write', async () => {
    const { processFunction } = await import('../src/processors/function.js');

    const stateManager = makeStateManager();

    // Simulates YAML/operator storage: behavior is a string, fields are flat
    const piece = {
      id: 'log-error',
      type: 'function',
      does: 'Log errors',
      properties: {
        behavior: 'write',
        store: 'error-store',
        intent: 'append',
      },
    };

    const ctx = {
      pieces: new Map([['log-error', piece]]),
      flows: new Map(),
      effects: new Map(),
      stateManager,
      handlerRegistry: {
        getHandler: () => undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
      effectRunner: {
        runPreEffects: async () => null,
        checkCache: () => null,
        storeCache: () => {},
        runErrorEffect: async () => {},
        hasLoadingEffect: () => false,
        hasCachingEffect: () => false,
      },
      getOutgoing: () => [],
      emitEvent: () => {},
      executionFlow: null,
    };

    const result = await processFunction(
      { id: 'log-error', type: 'function', properties: {}, children: [], parent: null },
      { error: 'something broke', pieceId: 'test' },
      ctx as any
    );

    // Write behavior passes through the payload
    expect(result.result).toEqual({ error: 'something broke', pieceId: 'test' });
    // State was written to the store
    expect(stateManager.read('error-store')).toHaveLength(1);
    expect(stateManager.read('error-store')[0]).toEqual({ error: 'something broke', pieceId: 'test' });
  });

  it('executes a function piece with flat behavior: map', async () => {
    const { processFunction } = await import('../src/processors/function.js');

    // Simulates operator storage: behavior is a string, mapping entries are flat
    // (the operator flattens behavior.fields into top-level properties)
    const piece = {
      id: 'transform',
      type: 'function',
      does: 'Transform payload',
      properties: {
        behavior: 'map',
        recipient: 'customer',
        subject: 'topic',
      },
    };

    const ctx = {
      pieces: new Map([['transform', piece]]),
      flows: new Map(),
      effects: new Map(),
      stateManager: makeStateManager(),
      handlerRegistry: {
        getHandler: () => undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
      effectRunner: {
        runPreEffects: async () => null,
        checkCache: () => null,
        storeCache: () => {},
        runErrorEffect: async () => {},
        hasLoadingEffect: () => false,
        hasCachingEffect: () => false,
      },
      getOutgoing: () => [],
      emitEvent: () => {},
      executionFlow: null,
    };

    const result = await processFunction(
      { id: 'transform', type: 'function', properties: {}, children: [], parent: null },
      { customer: 'Alice', topic: 'Hello' },
      ctx as any
    );

    expect(result.result).toEqual({ recipient: 'Alice', subject: 'Hello' });
  });

  it('executes a function piece with flat behavior: call (mocked)', async () => {
    const { processFunction } = await import('../src/processors/function.js');

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: 'ok' }),
    });

    const piece = {
      id: 'call-api',
      type: 'function',
      does: 'Call external API',
      properties: {
        behavior: 'call',
        url: 'https://api.example.com/submit',
        method: 'POST',
      },
    };

    const ctx = {
      pieces: new Map([['call-api', piece]]),
      flows: new Map(),
      effects: new Map(),
      stateManager: makeStateManager(),
      handlerRegistry: {
        getHandler: () => undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
      effectRunner: {
        runPreEffects: async () => null,
        checkCache: () => null,
        storeCache: () => {},
        runErrorEffect: async () => {},
        hasLoadingEffect: () => false,
        hasCachingEffect: () => false,
      },
      getOutgoing: () => [],
      emitEvent: () => {},
      executionFlow: null,
    };

    const result = await processFunction(
      { id: 'call-api', type: 'function', properties: {}, children: [], parent: null },
      { data: 'test' },
      ctx as any
    );

    expect(result.result).toEqual({ status: 'ok' });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.example.com/submit',
      expect.objectContaining({ method: 'POST' })
    );

    globalThis.fetch = originalFetch;
  });

  it('executes a function piece with flat behavior: route', async () => {
    const { processFunction } = await import('../src/processors/function.js');

    const piece = {
      id: 'router',
      type: 'function',
      does: 'Route by category',
      properties: {
        behavior: 'route',
        field: 'category',
        branches: { billing: 'finance', technical: 'engineering' },
      },
    };

    const ctx = {
      pieces: new Map([['router', piece]]),
      flows: new Map(),
      effects: new Map(),
      stateManager: makeStateManager(),
      handlerRegistry: {
        getHandler: () => undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
      effectRunner: {
        runPreEffects: async () => null,
        checkCache: () => null,
        storeCache: () => {},
        runErrorEffect: async () => {},
        hasLoadingEffect: () => false,
        hasCachingEffect: () => false,
      },
      getOutgoing: () => [],
      emitEvent: () => {},
      executionFlow: null,
    };

    const result = await processFunction(
      { id: 'router', type: 'function', properties: {}, children: [], parent: null },
      { category: 'billing', text: 'My bill is wrong' },
      ctx as any
    );

    expect(result.result).toEqual({ category: 'billing', text: 'My bill is wrong' });
  });

  it('function piece with handler still works after behavior fix (regression)', async () => {
    const { processFunction } = await import('../src/processors/function.js');

    const handlerFn = vi.fn().mockResolvedValue({ processed: true });

    const piece = {
      id: 'handler-test',
      type: 'function',
      does: 'Run handler',
      properties: { handler: 'myHandler' },
    };

    const ctx = {
      pieces: new Map([['handler-test', piece]]),
      flows: new Map(),
      effects: new Map(),
      stateManager: makeStateManager(),
      handlerRegistry: {
        getHandler: (name: string) => name === 'myHandler' ? handlerFn : undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
      effectRunner: {
        runPreEffects: async () => null,
        checkCache: () => null,
        storeCache: () => {},
        runErrorEffect: async () => {},
        hasLoadingEffect: () => false,
        hasCachingEffect: () => false,
      },
      getOutgoing: () => [],
      emitEvent: () => {},
      executionFlow: null,
    };

    const result = await processFunction(
      { id: 'handler-test', type: 'function', properties: {}, children: [], parent: null },
      { input: 'data' },
      ctx as any
    );

    expect(handlerFn).toHaveBeenCalledOnce();
    expect(result.result).toEqual({ processed: true });
  });

  it('function piece with no handler and no behavior passes through (regression)', async () => {
    const { processFunction } = await import('../src/processors/function.js');

    const piece = {
      id: 'passthrough',
      type: 'function',
      does: 'Pass through',
      properties: {},
    };

    const ctx = {
      pieces: new Map([['passthrough', piece]]),
      flows: new Map(),
      effects: new Map(),
      stateManager: makeStateManager(),
      handlerRegistry: {
        getHandler: () => undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
      effectRunner: {
        runPreEffects: async () => null,
        checkCache: () => null,
        storeCache: () => {},
        runErrorEffect: async () => {},
        hasLoadingEffect: () => false,
        hasCachingEffect: () => false,
      },
      getOutgoing: () => [],
      emitEvent: () => {},
      executionFlow: null,
    };

    const result = await processFunction(
      { id: 'passthrough', type: 'function', properties: {}, children: [], parent: null },
      { original: 'data' },
      ctx as any
    );

    expect(result.result).toEqual({ original: 'data' });
  });

  it('throws on invalid behavior format', async () => {
    const { processFunction } = await import('../src/processors/function.js');

    const piece = {
      id: 'bad-behavior',
      type: 'function',
      does: 'Bad behavior',
      properties: {
        behavior: 42, // invalid: neither string nor object
      },
    };

    const ctx = {
      pieces: new Map([['bad-behavior', piece]]),
      flows: new Map(),
      effects: new Map(),
      stateManager: makeStateManager(),
      handlerRegistry: {
        getHandler: () => undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
      effectRunner: {
        runPreEffects: async () => null,
        checkCache: () => null,
        storeCache: () => {},
        runErrorEffect: async () => {},
        hasLoadingEffect: () => false,
        hasCachingEffect: () => false,
      },
      getOutgoing: () => [],
      emitEvent: () => {},
      executionFlow: null,
    };

    await expect(
      processFunction(
        { id: 'bad-behavior', type: 'function', properties: {}, children: [], parent: null },
        {},
        ctx as any
      )
    ).rejects.toThrow('Invalid behavior definition on piece "bad-behavior"');
  });
});

// ── Nested object behavior format (YAML nesting) ──────────────
//
// When behavior is written as a nested YAML object:
//   behavior:
//     type: write
//     store: task-store
//     intent: replace-all
// This parses to { type: 'write', store: 'task-store', intent: 'replace-all' }
// The processor should extract all props except 'type' into 'fields'.

describe('function processor with nested object behavior format', () => {
  it('executes a function piece with nested object behavior: write', async () => {
    const { processFunction } = await import('../src/processors/function.js');

    const stateManager = makeStateManager();

    // Nested YAML format: behavior is an object with type + flat fields
    const piece = {
      id: 'save-tasks',
      type: 'function',
      does: 'Save tasks to store',
      properties: {
        behavior: {
          type: 'write',
          store: 'task-store',
          intent: 'replace-all',
        },
      },
    };

    const ctx = {
      pieces: new Map([['save-tasks', piece]]),
      flows: new Map(),
      effects: new Map(),
      stateManager,
      handlerRegistry: {
        getHandler: () => undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
      effectRunner: {
        runPreEffects: async () => null,
        checkCache: () => null,
        storeCache: () => {},
        runErrorEffect: async () => {},
        hasLoadingEffect: () => false,
        hasCachingEffect: () => false,
      },
      getOutgoing: () => [],
      emitEvent: () => {},
      executionFlow: null,
    };

    const result = await processFunction(
      { id: 'save-tasks', type: 'function', properties: piece.properties, children: [], parent: null },
      [{ id: 1, title: 'Task 1' }, { id: 2, title: 'Task 2' }],
      ctx as any
    );

    expect(result.result).toEqual([{ id: 1, title: 'Task 1' }, { id: 2, title: 'Task 2' }]);
    expect(stateManager.read('task-store')).toHaveLength(2);
  });

  it('executes nested object behavior: map', async () => {
    const { processFunction } = await import('../src/processors/function.js');

    const piece = {
      id: 'transform',
      type: 'function',
      does: 'Transform data',
      properties: {
        behavior: {
          type: 'map',
          greeting: 'Hello {{name}}',
          upper: 'name',
        },
      },
    };

    const stateManager = makeStateManager();

    const ctx = {
      pieces: new Map([['transform', piece]]),
      flows: new Map(),
      effects: new Map(),
      stateManager,
      handlerRegistry: {
        getHandler: () => undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
      effectRunner: {
        runPreEffects: async () => null,
        checkCache: () => null,
        storeCache: () => {},
        runErrorEffect: async () => {},
        hasLoadingEffect: () => false,
        hasCachingEffect: () => false,
      },
      getOutgoing: () => [],
      emitEvent: () => {},
      executionFlow: null,
    };

    const result = await processFunction(
      { id: 'transform', type: 'function', properties: piece.properties, children: [], parent: null },
      { name: 'Alice' },
      ctx as any
    );

    // map behavior resolves expressions: 'Hello {{name}}' → 'Hello Alice', 'name' → 'Alice'
    expect(result.result.greeting).toBe('Hello Alice');
    expect(result.result.upper).toBe('Alice');
  });

  it('still supports explicit { type, fields } format', async () => {
    const { processFunction } = await import('../src/processors/function.js');

    const stateManager = makeStateManager();

    // Explicit fields format: { type: 'write', fields: { store: 'x', intent: 'append' } }
    const piece = {
      id: 'save-data',
      type: 'function',
      does: 'Save data',
      properties: {
        behavior: {
          type: 'write',
          fields: {
            store: 'data-store',
            intent: 'append',
          },
        },
      },
    };

    const ctx = {
      pieces: new Map([['save-data', piece]]),
      flows: new Map(),
      effects: new Map(),
      stateManager,
      handlerRegistry: {
        getHandler: () => undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
      effectRunner: {
        runPreEffects: async () => null,
        checkCache: () => null,
        storeCache: () => {},
        runErrorEffect: async () => {},
        hasLoadingEffect: () => false,
        hasCachingEffect: () => false,
      },
      getOutgoing: () => [],
      emitEvent: () => {},
      executionFlow: null,
    };

    const result = await processFunction(
      { id: 'save-data', type: 'function', properties: piece.properties, children: [], parent: null },
      { value: 42 },
      ctx as any
    );

    expect(result.result).toEqual({ value: 42 });
    expect(stateManager.read('data-store')).toHaveLength(1);
  });
});
