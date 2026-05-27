import { describe, it, expect } from 'vitest';
import { processAuthHook } from '../src/processors/auth-hook.js';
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

describe('auth-hook processor', () => {
  it('processes a SIGNED_IN event and delivers to targets', async () => {
    const pieces = new Map([
      ['a1', { id: 'a1', type: 'auth-hook', does: 'on sign in', properties: { event: '*' } }],
    ]);
    const edges = [{ id: 'e1', from: 'a1', to: 'q1', properties: {} }];
    const ctx = makeCtx({ pieces, edges } as any);

    const result = await processAuthHook(
      { id: 'a1', type: 'auth-hook', properties: {}, children: [], parent: null },
      { event: 'SIGNED_IN', user: { id: 'u1', email: 'test@test.com' }, session: { access_token: 'tok' } },
      ctx
    );

    expect(result.result.event).toBe('SIGNED_IN');
    expect(result.result.user).toEqual({ id: 'u1', email: 'test@test.com' });
    expect(result.result.session).toEqual({ access_token: 'tok' });
    expect(result.targets).toHaveLength(1);
  });

  it('filters events by piece event property', async () => {
    const pieces = new Map([
      ['a1', { id: 'a1', type: 'auth-hook', does: 'on sign out only', properties: { event: 'SIGNED_OUT' } }],
    ]);
    const ctx = makeCtx({ pieces } as any);

    const result = await processAuthHook(
      { id: 'a1', type: 'auth-hook', properties: {}, children: [], parent: null },
      { event: 'SIGNED_IN', user: { id: 'u1' } },
      ctx
    );

    expect(result.result.skipped).toBe(true);
    expect(result.targets).toHaveLength(0);
  });

  it('filters edge targets by on property', async () => {
    const pieces = new Map([
      ['a1', { id: 'a1', type: 'auth-hook', does: 'all auth', properties: { event: '*' } }],
    ]);
    const edges = [
      { id: 'e1', from: 'a1', to: 'q1', properties: { on: 'SIGNED_IN' } },
      { id: 'e2', from: 'a1', to: 'q2', properties: { on: 'SIGNED_OUT' } },
    ];
    const ctx = makeCtx({ pieces, edges } as any);

    const result = await processAuthHook(
      { id: 'a1', type: 'auth-hook', properties: {}, children: [], parent: null },
      { event: 'SIGNED_IN', user: { id: 'u1' } },
      ctx
    );

    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
  });

  it('handles SIGNED_OUT with null user and session', async () => {
    const pieces = new Map([
      ['a1', { id: 'a1', type: 'auth-hook', does: 'sign out', properties: { event: 'SIGNED_OUT' } }],
    ]);
    const edges = [{ id: 'e1', from: 'a1', to: 'q1', properties: {} }];
    const ctx = makeCtx({ pieces, edges } as any);

    const result = await processAuthHook(
      { id: 'a1', type: 'auth-hook', properties: {}, children: [], parent: null },
      { event: 'SIGNED_OUT' },
      ctx
    );

    expect(result.result.user).toBe(null);
    expect(result.result.session).toBeUndefined();
  });

  it('returns empty targets for missing piece', async () => {
    const ctx = makeCtx();
    const result = await processAuthHook(
      { id: 'unknown', type: 'auth-hook', properties: {}, children: [], parent: null },
      { event: 'SIGNED_IN', user: { id: 'u1' } },
      ctx
    );
    expect(result.targets).toHaveLength(0);
  });

  it('returns empty targets for invalid auth event type', async () => {
    const pieces = new Map([
      ['a1', { id: 'a1', type: 'auth-hook', does: 'auth', properties: { event: '*' } }],
    ]);
    const ctx = makeCtx({ pieces } as any);

    const result = await processAuthHook(
      { id: 'a1', type: 'auth-hook', properties: {}, children: [], parent: null },
      { event: 'INVALID_EVENT', user: { id: 'u1' } },
      ctx
    );
    expect(result.targets).toHaveLength(0);
  });

  it('handles all valid auth event types', async () => {
    const pieces = new Map([
      ['a1', { id: 'a1', type: 'auth-hook', does: 'all', properties: { event: '*' } }],
    ]);
    const edges = [{ id: 'e1', from: 'a1', to: 'q1', properties: {} }];
    const ctx = makeCtx({ pieces, edges } as any);

    const events = ['INITIAL_SESSION', 'SIGNED_IN', 'SIGNED_OUT', 'PASSWORD_RECOVERY', 'TOKEN_REFRESHED', 'USER_UPDATED', 'MFA_CHALLENGE_VERIFIED'];

    for (const eventType of events) {
      const result = await processAuthHook(
        { id: 'a1', type: 'auth-hook', properties: {}, children: [], parent: null },
        { event: eventType, user: eventType === 'SIGNED_OUT' ? null : { id: 'u1' } },
        ctx
      );
      expect(result.result.event).toBe(eventType);
      expect(result.targets).toHaveLength(1);
    }
  });
});