import { describe, it, expect } from 'vitest';
import { processMutation } from '../src/processors/mutation.js';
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

describe('mutation processor (offline mode)', () => {
  it('processes an insert mutation in offline mode', async () => {
    const pieces = new Map([
      ['m1', { id: 'm1', type: 'mutation', does: 'insert message', properties: { table: 'messages', op: 'insert' } }],
    ]);
    const edges = [{ id: 'e1', from: 'm1', to: 's1', properties: {} }];
    const ctx = makeCtx({ pieces, edges } as any);

    const result = await processMutation(
      { id: 'm1', type: 'mutation', properties: {}, children: [], parent: null },
      { text: 'hello', conversation_id: 'conv-1' },
      ctx
    );

    expect(result.result.status).toBe(201);
    expect(result.targets).toHaveLength(1);
  });

  it('processes a delete mutation in offline mode', async () => {
    const pieces = new Map([
      ['m1', { id: 'm1', type: 'mutation', does: 'delete', properties: { table: 'messages', op: 'delete' } }],
    ]);
    const edges = [{ id: 'e1', from: 'm1', to: 's1', properties: {} }];
    const ctx = makeCtx({ pieces, edges } as any);

    const result = await processMutation(
      { id: 'm1', type: 'mutation', properties: {}, children: [], parent: null },
      { id: 1 },
      ctx
    );

    expect(result.result.status).toBe(204);
  });

  it('processes an upsert mutation in offline mode', async () => {
    const pieces = new Map([
      ['m1', { id: 'm1', type: 'mutation', does: 'upsert', properties: { table: 'messages', op: 'upsert', conflict: 'id' } }],
    ]);
    const edges = [{ id: 'e1', from: 'm1', to: 's1', properties: {} }];
    const ctx = makeCtx({ pieces, edges } as any);

    const result = await processMutation(
      { id: 'm1', type: 'mutation', properties: {}, children: [], parent: null },
      { id: 1, text: 'hello' },
      ctx
    );

    expect(result.result.status).toBe(201);
  });

  it('returns error when op is missing', async () => {
    const pieces = new Map([
      ['m1', { id: 'm1', type: 'mutation', does: 'no op', properties: { table: 'messages' } }],
    ]);
    const ctx = makeCtx({ pieces } as any);

    const result = await processMutation(
      { id: 'm1', type: 'mutation', properties: {}, children: [], parent: null },
      { text: 'hello' },
      ctx
    );

    expect(result.result.error).toContain('op');
    expect(result.targets).toHaveLength(0);
  });

  it('strips internal fields from insert payload', async () => {
    let capturedPayload: any = null;

    const mockClient = {
      from: (table: string) => ({
        insert: (data: any) => {
          capturedPayload = data;
          return {
            select: () => ({
              then: (resolve: any) => resolve({ data: [data], error: null, status: 201 }),
            }),
          };
        },
      }),
      auth: {},
      storage: {},
      channel: () => ({}),
      removeAllChannels: async () => {},
      getChannels: () => [],
    };

    const pieces = new Map([
      ['m1', { id: 'm1', type: 'mutation', does: 'insert', properties: { table: 'messages', op: 'insert' } }],
    ]);
    const edges = [{ id: 'e1', from: 'm1', to: 's1', properties: {} }];
    const ctx = makeCtx({ pieces, edges, offline: false, client: mockClient } as any);

    await processMutation(
      { id: 'm1', type: 'mutation', properties: {}, children: [], parent: null },
      { text: 'hello', __fanIndex: 0, __fanTotal: 3 },
      ctx
    );

    expect(capturedPayload.__fanIndex).toBeUndefined();
    expect(capturedPayload.__fanTotal).toBeUndefined();
    expect(capturedPayload.text).toBe('hello');
  });

  it('routes errors to error wires', async () => {
    const pieces = new Map([
      ['m1', { id: 'm1', type: 'mutation', does: 'insert', properties: { table: 'messages', op: 'insert' } }],
    ]);
    const edges = [
      { id: 'e1', from: 'm1', to: 's1', properties: {} },
      { id: 'e2', from: 'm1', to: 'err1', properties: { error: true } },
    ];
    const ctx = makeCtx({
      pieces,
      edges,
      offline: false,
      client: {
        from: () => ({
          insert: () => ({
            select: () => { throw new Error('duplicate key'); },
          }),
        }),
        auth: {},
        storage: {},
        channel: () => ({}),
        removeAllChannels: async () => {},
        getChannels: () => [],
      },
    } as any);

    const result = await processMutation(
      { id: 'm1', type: 'mutation', properties: {}, children: [], parent: null },
      { id: 1, text: 'hello' },
      ctx
    );

    expect(result.result.error).toBe('duplicate key');
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e2');
  });

  it('returns error in contract shape when no error wire', async () => {
    const pieces = new Map([
      ['m1', { id: 'm1', type: 'mutation', does: 'insert', properties: { table: 'messages', op: 'insert' } }],
    ]);
    const edges = [{ id: 'e1', from: 'm1', to: 's1', properties: {} }];
    const ctx = makeCtx({
      pieces,
      edges,
      offline: false,
      client: {
        from: () => ({
          insert: () => ({
            select: () => { throw new Error('RLS denied'); },
          }),
        }),
        auth: {},
        storage: {},
        channel: () => ({}),
        removeAllChannels: async () => {},
        getChannels: () => [],
      },
    } as any);

    const result = await processMutation(
      { id: 'm1', type: 'mutation', properties: {}, children: [], parent: null },
      { text: 'hello' },
      ctx
    );

    expect(result.result.error).toBe('RLS denied');
    // Normal wire still gets delivery with error in result
    expect(result.targets).toHaveLength(1);
  });

  it('handles update with filter using match', async () => {
    let matchCalled = false;
    let matchValues: any = null;

    const mockClient = {
      from: (table: string) => ({
        update: (data: any) => ({
          match: (filter: any) => {
            matchCalled = true;
            matchValues = filter;
            return {
              select: () => ({
                then: (resolve: any) => resolve({ data: [data], error: null, status: 200 }),
              }),
            };
          },
        }),
      }),
      auth: {},
      storage: {},
      channel: () => ({}),
      removeAllChannels: async () => {},
      getChannels: () => [],
    };

    const pieces = new Map([
      ['m1', { id: 'm1', type: 'mutation', does: 'update', properties: {
        table: 'messages', op: 'update', filter: { id: '{{messageId}}' },
      } }],
    ]);
    const edges = [{ id: 'e1', from: 'm1', to: 's1', properties: {} }];
    const ctx = makeCtx({ pieces, edges, offline: false, client: mockClient } as any);

    await processMutation(
      { id: 'm1', type: 'mutation', properties: {}, children: [], parent: null },
      { messageId: 42, text: 'updated' },
      ctx
    );

    expect(matchCalled).toBe(true);
    expect(matchValues).toEqual({ id: '42' });
  });

  it('resolves templates in table name', async () => {
    let capturedTable: string = '';

    const mockClient = {
      from: (table: string) => {
        capturedTable = table;
        return {
          insert: (data: any) => ({
            select: () => ({
              then: (resolve: any) => resolve({ data: [data], error: null, status: 201 }),
            }),
          }),
        };
      },
      auth: {},
      storage: {},
      channel: () => ({}),
      removeAllChannels: async () => {},
      getChannels: () => [],
    };

    const pieces = new Map([
      ['m1', { id: 'm1', type: 'mutation', does: 'insert', properties: { table: '{{tableName}}', op: 'insert' } }],
    ]);
    const edges = [{ id: 'e1', from: 'm1', to: 's1', properties: {} }];
    const ctx = makeCtx({ pieces, edges, offline: false, client: mockClient } as any);

    await processMutation(
      { id: 'm1', type: 'mutation', properties: {}, children: [], parent: null },
      { tableName: 'messages', text: 'hello' },
      ctx
    );

    expect(capturedTable).toBe('messages');
  });

  it('routes Supabase API errors (not thrown) to error wires', async () => {
    const pieces = new Map([
      ['m1', { id: 'm1', type: 'mutation', does: 'insert', properties: { table: 'messages', op: 'insert' } }],
    ]);
    const edges = [
      { id: 'e1', from: 'm1', to: 's1', properties: {} },
      { id: 'e2', from: 'm1', to: 'err1', properties: { error: true } },
    ];
    const ctx = makeCtx({
      pieces,
      edges,
      offline: false,
      client: {
        from: () => ({
          insert: () => ({
            select: () => ({
              then: (resolve: any) => resolve({ data: null, error: { message: 'duplicate key' }, status: 409 }),
            }),
          }),
        }),
        auth: {},
        storage: {},
        channel: () => ({}),
        removeAllChannels: async () => {},
        getChannels: () => [],
      },
    } as any);

    const result = await processMutation(
      { id: 'm1', type: 'mutation', properties: {}, children: [], parent: null },
      { text: 'hello' },
      ctx
    );

    expect(result.result.pieceId).toBe('m1');
    expect(result.result.error).toBe('duplicate key');
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e2');
  });

  it('embeds Supabase API error in result when no error wire', async () => {
    const pieces = new Map([
      ['m1', { id: 'm1', type: 'mutation', does: 'delete', properties: { table: 'messages', op: 'delete' } }],
    ]);
    const edges = [{ id: 'e1', from: 'm1', to: 's1', properties: {} }];
    const ctx = makeCtx({
      pieces,
      edges,
      offline: false,
      client: {
        from: () => ({
          delete: () => ({
            select: () => ({
              then: (resolve: any) => resolve({ data: null, error: { message: 'DELETE requires a WHERE clause' }, status: 400 }),
            }),
          }),
        }),
        auth: {},
        storage: {},
        channel: () => ({}),
        removeAllChannels: async () => {},
        getChannels: () => [],
      },
    } as any);

    const result = await processMutation(
      { id: 'm1', type: 'mutation', properties: {}, children: [], parent: null },
      {},
      ctx
    );

    expect(result.result.error).toBe('DELETE requires a WHERE clause');
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
  });

  it('skips error wires in normal delivery', async () => {
    const pieces = new Map([
      ['m1', { id: 'm1', type: 'mutation', does: 'insert', properties: { table: 'messages', op: 'insert' } }],
    ]);
    const edges = [
      { id: 'e1', from: 'm1', to: 's1', properties: {} },
      { id: 'e2', from: 'm1', to: 'err1', properties: { error: true } },
    ];
    const ctx = makeCtx({ pieces, edges } as any);

    const result = await processMutation(
      { id: 'm1', type: 'mutation', properties: {}, children: [], parent: null },
      { text: 'hello' },
      ctx
    );

    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
  });

  it('insert with fields property strips non-listed fields', async () => {
    const insertPayload = { text: 'hello', source: 'web', __fanIndex: 0 };
    const capturedPayload: any = {};

    const pieces = new Map([
      ['m1', { id: 'm1', type: 'mutation', does: 'Insert message', properties: { table: 'messages', op: 'insert', fields: ['text'] } }],
    ]);
    const edges = [{ id: 'e1', from: 'm1', to: 's1', properties: {} }];
    const ctx = makeCtx({
      pieces,
      edges,
      offline: false,
      client: {
        from: () => ({
          insert: (data: any) => {
            Object.assign(capturedPayload, data);
            return { select: () => ({ then: (resolve: any) => resolve({ data: [data], error: null, status: 201 }) }) };
          },
        }),
        auth: {},
        storage: {},
        channel: () => ({}),
        removeAllChannels: async () => {},
        getChannels: () => [],
      },
    } as any);

    const result = await processMutation(
      { id: 'm1', type: 'mutation', properties: {}, children: [], parent: null },
      insertPayload,
      ctx
    );

    // Only 'text' should be in the insert payload, 'source' and '__fanIndex' should be stripped
    expect(capturedPayload.text).toBe('hello');
    expect(capturedPayload.source).toBeUndefined();
    expect(capturedPayload.__fanIndex).toBeUndefined();
    expect(result.result.status).toBe(201);
  });

  it('update with fields property only sends listed fields', async () => {
    const updatePayload = { taskId: 8, status: 'done', extra: 'should-be-stripped' };
    const capturedPayload: any = {};

    const pieces = new Map([
      ['m1', { id: 'm1', type: 'mutation', does: 'Update status', properties: {
        table: 'tasks',
        op: 'update',
        fields: ['status'],  // Only 'status' is a real column
        filter: { id: '{{payload.id}}' },
      } }],
    ]);
    // The filter uses a template, but the payload doesn't have 'id' — it has 'taskId'
    // So the filter resolves to empty and update goes to all rows
    // (the app should use prepare-update handler to map taskId→id)

    const edges = [{ id: 'e1', from: 'm1', to: 's1', properties: {} }];
    const ctx = makeCtx({
      pieces,
      edges,
      offline: false,
      client: {
        from: () => ({
          update: (data: any) => {
            Object.assign(capturedPayload, data);
            return {
              match: () => ({
                select: () => ({ then: (resolve: any) => resolve({ data: [data], error: null, status: 200 }) }),
              }),
            };
          },
        }),
        auth: {},
        storage: {},
        channel: () => ({}),
        removeAllChannels: async () => {},
        getChannels: () => [],
      },
    } as any);

    // Simulate payload after prepare-update handler: { id: 8, status: 'done' }
    const preparedPayload = { id: 8, status: 'done', extra: 'should-be-stripped' };

    const result = await processMutation(
      { id: 'm1', type: 'mutation', properties: {}, children: [], parent: null },
      preparedPayload,
      ctx
    );

    // With fields: ['status'], only 'status' should be in the update payload
    // 'id' is in the filter (so it's in WHERE clause, not SET)
    // 'extra' should be stripped
    expect(capturedPayload.status).toBe('done');
    expect(capturedPayload.extra).toBeUndefined();
  });
});