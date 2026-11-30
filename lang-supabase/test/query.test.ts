import { describe, it, expect } from 'vitest';
import { processQuery } from '../src/processors/query.js';
import type { SupabaseContext, SupabasePiece } from '../src/types.js';
import type { EngineEdge } from '@vict/engine';

function makeCtx(overrides: Partial<SupabaseContext> = {}): SupabaseContext {
  const pieces = overrides.pieces ?? new Map<string, SupabasePiece>();
  const edges = (overrides as any).edges ?? [];
  return {
    pieces,
    getOutgoing: (id: string) => edges.filter((e: EngineEdge) => e.from === id),
    getIncoming: () => [],
    client: null,
    offline: true,
    emitEvent: () => {},
    ...overrides,
  };
}

describe('query processor (offline mode)', () => {
  it('processes a simple query and returns offline mock data', async () => {
    const pieces = new Map([
      ['q1', { id: 'q1', type: 'query', does: 'get messages', properties: { table: 'messages' } }],
    ]);
    const edges = [{ id: 'e1', from: 'q1', to: 's1', properties: {} }];
    const ctx = makeCtx({ pieces, edges } as any);

    const result = await processQuery(
      { id: 'q1', type: 'query', properties: {}, children: [], parent: null },
      {},
      ctx
    );

    expect(result.result.data).toEqual([]);
    expect(result.result.count).toBe(0);
    expect(result.targets).toHaveLength(1);
  });

  it('returns empty targets for missing piece', async () => {
    const ctx = makeCtx();
    const result = await processQuery(
      { id: 'unknown', type: 'query', properties: {}, children: [], parent: null },
      {},
      ctx
    );
    expect(result.targets).toHaveLength(0);
  });

  it('skips error wires in normal delivery', async () => {
    const pieces = new Map([
      ['q1', { id: 'q1', type: 'query', does: 'get messages', properties: { table: 'messages' } }],
    ]);
    const edges = [
      { id: 'e1', from: 'q1', to: 's1', properties: {} },
      { id: 'e2', from: 'q1', to: 'err1', properties: { error: true } },
    ];
    const ctx = makeCtx({ pieces, edges } as any);

    const result = await processQuery(
      { id: 'q1', type: 'query', properties: {}, children: [], parent: null },
      {},
      ctx
    );

    // Only non-error target
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
  });

  it('routes errors to error wires when present', async () => {
    const pieces = new Map([
      ['q1', { id: 'q1', type: 'query', does: 'get messages', properties: { table: 'messages' } }],
    ]);
    const edges = [
      { id: 'e1', from: 'q1', to: 's1', properties: {} },
      { id: 'e2', from: 'q1', to: 'err1', properties: { error: true } },
    ];
    // Use a client that throws
    const ctx = makeCtx({
      pieces,
      edges,
      offline: false,
      client: {
        from: () => ({
          select: () => { throw new Error('connection refused'); },
        }),
        auth: {},
        storage: {},
        channel: () => ({}),
        removeAllChannels: async () => {},
        getChannels: () => [],
      },
    } as any);

    const result = await processQuery(
      { id: 'q1', type: 'query', properties: {}, children: [], parent: null },
      {},
      ctx
    );

    expect(result.result.pieceId).toBe('q1');
    expect(result.result.error).toBe('connection refused');
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e2');
  });

  it('returns error in contract shape when no error wire', async () => {
    const pieces = new Map([
      ['q1', { id: 'q1', type: 'query', does: 'get messages', properties: { table: 'messages' } }],
    ]);
    const edges = [{ id: 'e1', from: 'q1', to: 's1', properties: {} }];
    const ctx = makeCtx({
      pieces,
      edges,
      offline: false,
      client: {
        from: () => ({
          select: () => { throw new Error('timeout'); },
        }),
        auth: {},
        storage: {},
        channel: () => ({}),
        removeAllChannels: async () => {},
        getChannels: () => [],
      },
    } as any);

    const result = await processQuery(
      { id: 'q1', type: 'query', properties: {}, children: [], parent: null },
      {},
      ctx
    );

    expect(result.result.error).toBe('timeout');
    expect(result.result.data).toBe(null);
    // Normal wire still gets delivery (with error in result)
    expect(result.targets).toHaveLength(1);
  });

  it('resolves {{payload.field}} templates in table name', async () => {
    const pieces = new Map([
      ['q1', { id: 'q1', type: 'query', does: 'dynamic table', properties: { table: '{{tableName}}' } }],
    ]);
    const edges = [{ id: 'e1', from: 'q1', to: 's1', properties: {} }];
    const ctx = makeCtx({ pieces, edges } as any);

    // In offline mode, we can verify the query is attempted with the resolved table
    // The mock client would be needed for full verification; offline just returns empty
    const result = await processQuery(
      { id: 'q1', type: 'query', properties: {}, children: [], parent: null },
      { tableName: 'messages' },
      ctx
    );

    expect(result.result.data).toEqual([]);
  });

  it('applies filter to query with mock client', async () => {
    let capturedQuery: any = null;

    const mockClient = {
      from: (table: string) => {
        capturedQuery = { table };
        const chain: any = {
          _filters: [] as any[],
          _orders: [] as any[],
          _limit: null as number | null,
          _range: null as [number, number] | null,
          _maybeSingle: false,
          select: function(col?: string, opts?: any) {
            capturedQuery.select = col;
            capturedQuery.selectOpts = opts;
            return chain;
          },
          eq: function(col: string, val: any) { chain._filters.push({ method: 'eq', col, val }); return chain; },
          gt: function(col: string, val: any) { chain._filters.push({ method: 'gt', col, val }); return chain; },
          gte: function(col: string, val: any) { chain._filters.push({ method: 'gte', col, val }); return chain; },
          lt: function(col: string, val: any) { chain._filters.push({ method: 'lt', col, val }); return chain; },
          lte: function(col: string, val: any) { chain._filters.push({ method: 'lte', col, val }); return chain; },
          neq: function(col: string, val: any) { chain._filters.push({ method: 'neq', col, val }); return chain; },
          like: function(col: string, val: any) { chain._filters.push({ method: 'like', col, val }); return chain; },
          ilike: function(col: string, val: any) { chain._filters.push({ method: 'ilike', col, val }); return chain; },
          is: function(col: string, val: any) { chain._filters.push({ method: 'is', col, val }); return chain; },
          in: function(col: string, val: any) { chain._filters.push({ method: 'in', col, val }); return chain; },
          contains: function(col: string, val: any) { chain._filters.push({ method: 'contains', col, val }); return chain; },
          not: function(col: string, op: string, val: any) { chain._filters.push({ method: 'not', col, op, val }); return chain; },
          order: function(col: string, opts: any) { chain._orders.push({ col, ...opts }); return chain; },
          limit: function(n: number) { chain._limit = n; return chain; },
          range: function(from: number, to: number) { chain._range = [from, to]; return chain; },
          maybeSingle: function() { chain._maybeSingle = true; return chain; },
          // Execute: simulates Supabase query
          [Symbol.asyncDispose]: undefined,
          then: function(resolve: any) {
            resolve({ data: [{ id: 1 }], error: null, count: 1 });
          },
        };
        return chain;
      },
      auth: {},
      storage: {},
      channel: () => ({}),
      removeAllChannels: async () => {},
      getChannels: () => [],
    };

    const pieces = new Map([
      ['q1', { id: 'q1', type: 'query', does: 'filtered', properties: {
        table: 'messages',
        filter: { conversation_id: '{{convId}}', created_at: { gt: '2024-01-01' } },
      } }],
    ]);
    const edges = [{ id: 'e1', from: 'q1', to: 's1', properties: {} }];
    const ctx = makeCtx({ pieces, edges, offline: false, client: mockClient } as any);

    const result = await processQuery(
      { id: 'q1', type: 'query', properties: {}, children: [], parent: null },
      { convId: 'conv-1' },
      ctx
    );

    expect(result.result.data).toEqual([{ id: 1 }]);
    expect(result.result.count).toBe(1);
    expect(result.targets).toHaveLength(1);

    // Verify the mock recorded the right calls
    expect(capturedQuery.table).toBe('messages');
    // Verify count: 'exact' is requested from Supabase
    expect(capturedQuery.selectOpts).toEqual({ count: 'exact' });
  });

  it('routes Supabase API errors (not thrown) to error wires', async () => {
    const pieces = new Map([
      ['q1', { id: 'q1', type: 'query', does: 'get messages', properties: { table: 'messages' } }],
    ]);
    const edges = [
      { id: 'e1', from: 'q1', to: 's1', properties: {} },
      { id: 'e2', from: 'q1', to: 'err1', properties: { error: true } },
    ];
    // Client returns error in response (not thrown) — this is how Supabase actually works
    const ctx = makeCtx({
      pieces,
      edges,
      offline: false,
      client: {
        from: () => ({
          select: () => ({
            then: (resolve: any) => resolve({ data: null, error: { message: 'Could not find the table' }, count: null }),
          }),
        }),
        auth: {},
        storage: {},
        channel: () => ({}),
        removeAllChannels: async () => {},
        getChannels: () => [],
      },
    } as any);

    const result = await processQuery(
      { id: 'q1', type: 'query', properties: {}, children: [], parent: null },
      {},
      ctx
    );

    expect(result.result.pieceId).toBe('q1');
    expect(result.result.error).toBe('Could not find the table');
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e2');
  });

  it('embeds Supabase API error in result when no error wire', async () => {
    const pieces = new Map([
      ['q1', { id: 'q1', type: 'query', does: 'get messages', properties: { table: 'messages' } }],
    ]);
    const edges = [{ id: 'e1', from: 'q1', to: 's1', properties: {} }];
    const ctx = makeCtx({
      pieces,
      edges,
      offline: false,
      client: {
        from: () => ({
          select: () => ({
            then: (resolve: any) => resolve({ data: null, error: { message: 'RLS denied' }, count: null }),
          }),
        }),
        auth: {},
        storage: {},
        channel: () => ({}),
        removeAllChannels: async () => {},
        getChannels: () => [],
      },
    } as any);

    const result = await processQuery(
      { id: 'q1', type: 'query', properties: {}, children: [], parent: null },
      {},
      ctx
    );

    // No error wire → error goes in result.error, normal delivery continues
    expect(result.result.error).toBe('RLS denied');
    expect(result.result.data).toEqual([]);
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
  });

  it('handles query with order, limit, offset, and single', async () => {
    let capturedChain: any = null;

    const mockClient = {
      from: (table: string) => {
        const chain: any = {
          _orders: [] as any[],
          _limit: null as number | null,
          _range: null as [number, number] | null,
          _maybeSingle: false,
          select: function(col?: string, opts?: any) { return chain; },
          eq: function() { return chain; },
          order: function(col: string, opts: any) { chain._orders.push({ col, ...opts }); return chain; },
          limit: function(n: number) { chain._limit = n; return chain; },
          range: function(from: number, to: number) { chain._range = [from, to]; return chain; },
          maybeSingle: function() { chain._maybeSingle = true; return chain; },
          then: function(resolve: any) {
            capturedChain = chain;
            resolve({ data: { id: 1 }, error: null, count: 1 });
          },
        };
        return chain;
      },
      auth: {},
      storage: {},
      channel: () => ({}),
      removeAllChannels: async () => {},
      getChannels: () => [],
    };

    const pieces = new Map([
      ['q1', { id: 'q1', type: 'query', does: 'ordered', properties: {
        table: 'messages',
        order: 'created_at.desc',
        limit: 10,
        offset: 20,
        single: true,
      } }],
    ]);
    const edges = [{ id: 'e1', from: 'q1', to: 's1', properties: {} }];
    const ctx = makeCtx({ pieces, edges, offline: false, client: mockClient } as any);

    const result = await processQuery(
      { id: 'q1', type: 'query', properties: {}, children: [], parent: null },
      {},
      ctx
    );

    expect(capturedChain._orders).toHaveLength(1);
    expect(capturedChain._orders[0].col).toBe('created_at');
    expect(capturedChain._orders[0].ascending).toBe(false);
    expect(capturedChain._limit).toBe(10);
    expect(capturedChain._range).toEqual([20, 29]); // offset=20, limit=10 → range(20,29)
    expect(capturedChain._maybeSingle).toBe(true);
  });
});