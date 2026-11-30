import { describe, it, expect } from 'vitest';
import { processRealtime } from '../src/processors/realtime.js';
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

describe('realtime processor', () => {
  it('processes a valid INSERT event and delivers to targets', async () => {
    const pieces = new Map([
      ['r1', { id: 'r1', type: 'realtime', does: 'watch messages', properties: { table: 'messages', event: '*' } }],
    ]);
    const edges = [
      { id: 'e1', from: 'r1', to: 'q1', properties: {} },
    ];
    const ctx = makeCtx({ pieces, edges } as any);

    const result = await processRealtime(
      { id: 'r1', type: 'realtime', properties: {}, children: [], parent: null },
      { eventType: 'INSERT', table: 'messages', new: { id: 1, text: 'hello' }, schema: 'public' },
      ctx
    );

    expect(result.result.event).toBe('INSERT');
    expect(result.result.table).toBe('messages');
    expect(result.result.new).toEqual({ id: 1, text: 'hello' });
    expect(result.targets).toHaveLength(1);
  });

  it('filters events by piece event property', async () => {
    const pieces = new Map([
      ['r1', { id: 'r1', type: 'realtime', does: 'watch inserts', properties: { table: 'messages', event: 'INSERT' } }],
    ]);
    const ctx = makeCtx({ pieces } as any);

    // UPDATE event should be filtered out
    const result = await processRealtime(
      { id: 'r1', type: 'realtime', properties: {}, children: [], parent: null },
      { eventType: 'UPDATE', table: 'messages', new: { id: 1 }, old: { id: 1 }, schema: 'public' },
      ctx
    );

    expect(result.result.skipped).toBe(true);
    expect(result.targets).toHaveLength(0);
  });

  it('filters edge targets by on property', async () => {
    const pieces = new Map([
      ['r1', { id: 'r1', type: 'realtime', does: 'watch', properties: { table: 'messages', event: '*' } }],
    ]);
    const edges = [
      { id: 'e1', from: 'r1', to: 'q1', properties: { on: 'INSERT' } },
      { id: 'e2', from: 'r1', to: 'q2', properties: { on: 'UPDATE' } },
      { id: 'e3', from: 'r1', to: 'q3', properties: {} },
    ];
    const ctx = makeCtx({ pieces, edges } as any);

    const result = await processRealtime(
      { id: 'r1', type: 'realtime', properties: {}, children: [], parent: null },
      { eventType: 'INSERT', table: 'messages', new: { id: 1 }, schema: 'public' },
      ctx
    );

    // Should deliver to e1 (on: INSERT matches) and e3 (no on filter)
    expect(result.targets).toHaveLength(2);
    expect(result.targets.map(t => t.edgeId)).toContain('e1');
    expect(result.targets.map(t => t.edgeId)).toContain('e3');
    expect(result.targets.map(t => t.edgeId)).not.toContain('e2');
  });

  it('returns empty targets for missing piece', async () => {
    const ctx = makeCtx();
    const result = await processRealtime(
      { id: 'unknown', type: 'realtime', properties: {}, children: [], parent: null },
      { eventType: 'INSERT', table: 'messages', schema: 'public' },
      ctx
    );
    expect(result.targets).toHaveLength(0);
  });

  it('returns empty targets for invalid payload', async () => {
    const pieces = new Map([
      ['r1', { id: 'r1', type: 'realtime', does: 'watch', properties: { table: 'messages' } }],
    ]);
    const ctx = makeCtx({ pieces } as any);

    const result = await processRealtime(
      { id: 'r1', type: 'realtime', properties: {}, children: [], parent: null },
      'not an object',
      ctx
    );
    expect(result.targets).toHaveLength(0);
  });

  it('accepts payload.event as alternative to eventType', async () => {
    const pieces = new Map([
      ['r1', { id: 'r1', type: 'realtime', does: 'watch', properties: { table: 'messages', event: '*' } }],
    ]);
    const ctx = makeCtx({ pieces } as any);

    const result = await processRealtime(
      { id: 'r1', type: 'realtime', properties: {}, children: [], parent: null },
      { event: 'DELETE', table: 'messages', old: { id: 1 }, schema: 'public' },
      ctx
    );

    expect(result.result.event).toBe('DELETE');
    expect(result.result.old).toEqual({ id: 1 });
  });

  it('defaults schema to public when not in payload', async () => {
    const pieces = new Map([
      ['r1', { id: 'r1', type: 'realtime', does: 'watch', properties: { table: 'messages' } }],
    ]);
    const ctx = makeCtx({ pieces } as any);

    const result = await processRealtime(
      { id: 'r1', type: 'realtime', properties: {}, children: [], parent: null },
      { eventType: 'INSERT', table: 'messages', new: { id: 1 } },
      ctx
    );

    expect(result.result.schema).toBe('public');
  });
});