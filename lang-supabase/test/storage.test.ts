import { describe, it, expect } from 'vitest';
import { processStorage } from '../src/processors/storage.js';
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

describe('storage processor (offline mode)', () => {
  it('processes an upload in offline mode', async () => {
    const pieces = new Map([
      ['st1', { id: 'st1', type: 'storage', does: 'upload avatar', properties: { bucket: 'avatars', op: 'upload', path: 'user1.png' } }],
    ]);
    const edges = [{ id: 'e1', from: 'st1', to: 's1', properties: {} }];
    const ctx = makeCtx({ pieces, edges } as any);

    const result = await processStorage(
      { id: 'st1', type: 'storage', properties: {}, children: [], parent: null },
      { file: 'binary-data' },
      ctx
    );

    expect(result.result.path).toBe('user1.png');
    expect(result.targets).toHaveLength(1);
  });

  it('processes a download in offline mode', async () => {
    const pieces = new Map([
      ['st1', { id: 'st1', type: 'storage', does: 'download', properties: { bucket: 'avatars', op: 'download', path: 'user1.png' } }],
    ]);
    const ctx = makeCtx({ pieces } as any);

    const result = await processStorage(
      { id: 'st1', type: 'storage', properties: {}, children: [], parent: null },
      {},
      ctx
    );

    expect(result.result.path).toBe('user1.png');
  });

  it('generates public-url in offline mode', async () => {
    const pieces = new Map([
      ['st1', { id: 'st1', type: 'storage', does: 'get url', properties: { bucket: 'public-bucket', op: 'public-url', path: 'logo.png' } }],
    ]);
    const ctx = makeCtx({ pieces } as any);

    const result = await processStorage(
      { id: 'st1', type: 'storage', properties: {}, children: [], parent: null },
      {},
      ctx
    );

    expect(result.result.data).toContain('logo.png');
    expect(result.result.data).toContain('public-bucket');
  });

  it('returns error when op is missing', async () => {
    const pieces = new Map([
      ['st1', { id: 'st1', type: 'storage', does: 'no op', properties: { bucket: 'avatars' } }],
    ]);
    const ctx = makeCtx({ pieces } as any);

    const result = await processStorage(
      { id: 'st1', type: 'storage', properties: {}, children: [], parent: null },
      {},
      ctx
    );

    expect(result.result.error).toContain('op');
    expect(result.targets).toHaveLength(0);
  });

  it('returns empty targets for missing piece', async () => {
    const ctx = makeCtx();
    const result = await processStorage(
      { id: 'unknown', type: 'storage', properties: {}, children: [], parent: null },
      {},
      ctx
    );
    expect(result.targets).toHaveLength(0);
  });

  it('routes Supabase API errors (not thrown) to error wires', async () => {
    const pieces = new Map([
      ['st1', { id: 'st1', type: 'storage', does: 'upload', properties: { bucket: 'avatars', op: 'upload', path: 'big.png' } }],
    ]);
    const edges = [
      { id: 'e1', from: 'st1', to: 's1', properties: {} },
      { id: 'e2', from: 'st1', to: 'err1', properties: { error: true } },
    ];
    const ctx = makeCtx({
      pieces,
      edges,
      offline: false,
      client: {
        storage: {
          from: () => ({
            upload: () => ({
              then: (resolve: any) => resolve({ data: null, error: { message: 'Bucket not found' } }),
            }),
          }),
        },
        auth: {},
        channel: () => ({}),
        removeAllChannels: async () => {},
        getChannels: () => [],
      },
    } as any);

    const result = await processStorage(
      { id: 'st1', type: 'storage', properties: {}, children: [], parent: null },
      { file: 'data' },
      ctx
    );

    expect(result.result.pieceId).toBe('st1');
    expect(result.result.error).toBe('Bucket not found');
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e2');
  });

  it('embeds Supabase API error in result when no error wire', async () => {
    const pieces = new Map([
      ['st1', { id: 'st1', type: 'storage', does: 'upload', properties: { bucket: 'avatars', op: 'upload', path: 'big.png' } }],
    ]);
    const edges = [{ id: 'e1', from: 'st1', to: 's1', properties: {} }];
    const ctx = makeCtx({
      pieces,
      edges,
      offline: false,
      client: {
        storage: {
          from: () => ({
            upload: () => ({
              then: (resolve: any) => resolve({ data: null, error: { message: 'Bucket not found' } }),
            }),
          }),
        },
        auth: {},
        channel: () => ({}),
        removeAllChannels: async () => {},
        getChannels: () => [],
      },
    } as any);

    const result = await processStorage(
      { id: 'st1', type: 'storage', properties: {}, children: [], parent: null },
      { file: 'data' },
      ctx
    );

    expect(result.result.error).toBe('Bucket not found');
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
  });

  it('routes errors to error wires', async () => {
    const pieces = new Map([
      ['st1', { id: 'st1', type: 'storage', does: 'upload', properties: { bucket: 'avatars', op: 'upload', path: 'big.png' } }],
    ]);
    const edges = [
      { id: 'e1', from: 'st1', to: 's1', properties: {} },
      { id: 'e2', from: 'st1', to: 'err1', properties: { error: true } },
    ];
    const ctx = makeCtx({
      pieces,
      edges,
      offline: false,
      client: {
        storage: {
          from: () => ({
            upload: () => { throw new Error('file too large'); },
          }),
        },
        auth: {},
        channel: () => ({}),
        removeAllChannels: async () => {},
        getChannels: () => [],
      },
    } as any);

    const result = await processStorage(
      { id: 'st1', type: 'storage', properties: {}, children: [], parent: null },
      { file: 'big-file' },
      ctx
    );

    expect(result.result.error).toBe('file too large');
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e2');
  });

  it('resolves templates in path', async () => {
    const pieces = new Map([
      ['st1', { id: 'st1', type: 'storage', does: 'upload', properties: { bucket: 'avatars', op: 'upload', path: '{{userId}}/avatar.png' } }],
    ]);
    const ctx = makeCtx({ pieces } as any);

    const result = await processStorage(
      { id: 'st1', type: 'storage', properties: {}, children: [], parent: null },
      { userId: 'user-42' },
      ctx
    );

    expect(result.result.path).toBe('user-42/avatar.png');
  });

  it('processes a signed-url with mock client', async () => {
    const mockClient = {
      storage: {
        from: (bucket: string) => ({
          createSignedUrl: (path: string, expiresIn: number) => ({
            then: (resolve: any) => resolve({ data: { signedUrl: `https://supabase.co/signed/${path}?expires=${expiresIn}` }, error: null }),
          }),
        }),
      },
      auth: {},
      channel: () => ({}),
      removeAllChannels: async () => {},
      getChannels: () => [],
    };

    const pieces = new Map([
      ['st1', { id: 'st1', type: 'storage', does: 'signed url', properties: { bucket: 'docs', op: 'signed-url', path: 'report.pdf', expiresIn: 7200 } }],
    ]);
    const edges = [{ id: 'e1', from: 'st1', to: 's1', properties: {} }];
    const ctx = makeCtx({ pieces, edges, offline: false, client: mockClient } as any);

    const result = await processStorage(
      { id: 'st1', type: 'storage', properties: {}, children: [], parent: null },
      {},
      ctx
    );

    expect(result.result.data).toContain('report.pdf');
    expect(result.result.metadata?.expiresIn).toBe(7200);
    expect(result.targets).toHaveLength(1);
  });

  it('processes a remove operation with mock client', async () => {
    const mockClient = {
      storage: {
        from: (bucket: string) => ({
          remove: (paths: string[]) => ({
            then: (resolve: any) => resolve({ data: paths.map(p => ({ name: p })), error: null }),
          }),
        }),
      },
      auth: {},
      channel: () => ({}),
      removeAllChannels: async () => {},
      getChannels: () => [],
    };

    const pieces = new Map([
      ['st1', { id: 'st1', type: 'storage', does: 'remove', properties: { bucket: 'temp', op: 'remove', path: 'old-file.txt' } }],
    ]);
    const edges = [{ id: 'e1', from: 'st1', to: 's1', properties: {} }];
    const ctx = makeCtx({ pieces, edges, offline: false, client: mockClient } as any);

    const result = await processStorage(
      { id: 'st1', type: 'storage', properties: {}, children: [], parent: null },
      {},
      ctx
    );

    expect(result.result.path).toBe('old-file.txt');
    expect(result.targets).toHaveLength(1);
  });

  it('processes a move operation with payload.from/to', async () => {
    const mockClient = {
      storage: {
        from: (bucket: string) => ({
          move: (fromPath: string, toPath: string) => ({
            then: (resolve: any) => resolve({ data: null, error: null }),
          }),
        }),
      },
      auth: {},
      channel: () => ({}),
      removeAllChannels: async () => {},
      getChannels: () => [],
    };

    const pieces = new Map([
      ['st1', { id: 'st1', type: 'storage', does: 'move', properties: { bucket: 'files', op: 'move' } }],
    ]);
    const edges = [{ id: 'e1', from: 'st1', to: 's1', properties: {} }];
    const ctx = makeCtx({ pieces, edges, offline: false, client: mockClient } as any);

    const result = await processStorage(
      { id: 'st1', type: 'storage', properties: {}, children: [], parent: null },
      { from: 'old.png', to: 'new.png' },
      ctx
    );

    expect(result.result.path).toContain('old.png');
    expect(result.result.path).toContain('new.png');
  });
});