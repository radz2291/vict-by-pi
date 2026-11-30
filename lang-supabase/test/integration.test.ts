import { describe, it, expect } from 'vitest';
import { SupabaseGrammar } from '../src/grammar.js';
import type { EngineEdge } from '@vict/engine';

describe('SupabaseGrammar integration', () => {
  it('boots and processes a realtime → query flow', async () => {
    const grammar = new SupabaseGrammar();

    // Pre-boot with pieces
    grammar.preBoot({
      pieces: [
        { id: 'new-msg', type: 'realtime', does: 'Watch new messages', properties: { table: 'messages', event: 'INSERT' } },
        { id: 'get-details', type: 'query', does: 'Get full message', properties: { table: 'messages', filter: { id: '{{new.id}}' }, single: true } },
      ],
      flows: [],
      effects: [],
    });

    // Mock outgoing edges
    const edges: EngineEdge[] = [
      { id: 'e1', from: 'new-msg', to: 'get-details', properties: {}, scope: null },
    ];
    const getOutgoing = (id: string) => edges.filter(e => e.from === id);

    // Boot (re-feeds pieces, same as runtime does)
    await grammar.boot({
      pieces: [
        { id: 'new-msg', type: 'realtime', does: 'Watch new messages', properties: { table: 'messages', event: 'INSERT' } },
        { id: 'get-details', type: 'query', does: 'Get full message', properties: { table: 'messages', filter: { id: '{{new.id}}' }, single: true } },
      ],
      flows: [],
      effects: [],
    }, getOutgoing);

    // Process realtime event
    const realtimeResult = await grammar.processNode(
      { id: 'new-msg', type: 'realtime', properties: {}, children: [], parent: null },
      { eventType: 'INSERT', table: 'messages', new: { id: 42, text: 'hello' }, schema: 'public' }
    );

    expect(realtimeResult.result.event).toBe('INSERT');
    expect(realtimeResult.result.new.id).toBe(42);
    expect(realtimeResult.targets).toHaveLength(1);

    // Process query with realtime output (offline mode → empty data)
    const queryResult = await grammar.processNode(
      { id: 'get-details', type: 'query', properties: {}, children: [], parent: null },
      realtimeResult.result
    );

    expect(queryResult.result.data).toEqual([]); // offline mock
    expect(queryResult.result.count).toBe(0);
  });

  it('boots and processes an auth-hook → mutation flow', async () => {
    const grammar = new SupabaseGrammar();

    grammar.preBoot({
      pieces: [
        { id: 'on-signin', type: 'auth-hook', does: 'On sign in', properties: { event: 'SIGNED_IN' } },
        { id: 'log-event', type: 'mutation', does: 'Log auth event', properties: { table: 'auth_logs', op: 'insert' } },
      ],
      flows: [],
      effects: [],
    });

    const edges: EngineEdge[] = [
      { id: 'e1', from: 'on-signin', to: 'log-event', properties: {}, scope: null },
    ];
    const getOutgoing = (id: string) => edges.filter(e => e.from === id);

    await grammar.boot({
      pieces: [
        { id: 'on-signin', type: 'auth-hook', does: 'On sign in', properties: { event: 'SIGNED_IN' } },
        { id: 'log-event', type: 'mutation', does: 'Log auth event', properties: { table: 'auth_logs', op: 'insert' } },
      ],
      flows: [],
      effects: [],
    }, getOutgoing);

    // Auth event should be filtered if not SIGNED_IN
    const filteredResult = await grammar.processNode(
      { id: 'on-signin', type: 'auth-hook', properties: {}, children: [], parent: null },
      { event: 'TOKEN_REFRESHED', user: { id: 'u1' } }
    );
    expect(filteredResult.result.skipped).toBe(true);

    // SIGNED_IN should pass
    const authResult = await grammar.processNode(
      { id: 'on-signin', type: 'auth-hook', properties: {}, children: [], parent: null },
      { event: 'SIGNED_IN', user: { id: 'u1' }, session: { access_token: 'tok' } }
    );
    expect(authResult.result.event).toBe('SIGNED_IN');
    expect(authResult.targets).toHaveLength(1);

    // Mutation in offline mode
    const mutationResult = await grammar.processNode(
      { id: 'log-event', type: 'mutation', properties: {}, children: [], parent: null },
      authResult.result
    );
    expect(mutationResult.result.status).toBe(201); // insert
  });

  it('handles missing piece gracefully', async () => {
    const grammar = new SupabaseGrammar();
    await grammar.boot({ pieces: [], flows: [], effects: [] }, () => []);

    const result = await grammar.processNode(
      { id: 'unknown', type: 'query', properties: {}, children: [], parent: null },
      { some: 'data' }
    );

    expect(result.result).toEqual({ some: 'data' });
    expect(result.targets).toHaveLength(0);
  });

  it('returns stop for processError', async () => {
    const grammar = new SupabaseGrammar();
    const result = await grammar.processError(
      { id: 'q1', type: 'query', properties: {}, children: [], parent: null },
      new Error('test error')
    );
    expect(result.action).toBe('stop');
  });

  it('all 5 types are in the types array', () => {
    const grammar = new SupabaseGrammar();
    expect(grammar.types).toContain('query');
    expect(grammar.types).toContain('mutation');
    expect(grammar.types).toContain('realtime');
    expect(grammar.types).toContain('auth-hook');
    expect(grammar.types).toContain('storage');
    expect(grammar.types).toHaveLength(5);
  });

  it('getSchemaData returns complete grammar info', () => {
    const grammar = new SupabaseGrammar();
    const schema = grammar.getSchemaData();
    expect(schema.id).toBe('supabase');
    expect(schema.types).toHaveLength(5);
    expect(schema.validConnections.length).toBeGreaterThan(0);
    expect(schema.typeDefinitions).toBeDefined();
    expect(schema.typeDefinitions!.length).toBe(5);
  });
});