import { describe, it, expect } from 'vitest';
import { resolvePieceParams, resolveValue } from '../src/params.js';
import { DataLayer } from '../src/data-layer.js';
import type { AppPiece, DataLayer as DL } from '../src/types.js';

describe('Params', () => {
  it('resolves literal param values', () => {
    const piece: AppPiece = { id: 'p', type: 'function', does: 'test', properties: { params: { scope: 'screen', count: 5 } } };
    const dl = new DataLayer() as unknown as DL;
    const result = resolvePieceParams(piece, dl);
    expect(result.scope).toBe('screen');
    expect(result.count).toBe(5);
  });

  it('resolves {{storeId.field}} data references', () => {
    const dl = new DataLayer();
    dl.init([{ id: 'session', type: 'store', does: 'session', properties: {} }]);
    dl.write('session', { userId: 'abc123', role: 'admin' });

    const piece: AppPiece = { id: 'p', type: 'function', does: 'test', properties: { params: { userId: '{{session.userId}}' } } };
    const result = resolvePieceParams(piece, dl as unknown as DL);
    expect(result.userId).toBe('abc123');
  });

  it('resolves nested field access', () => {
    const dl = new DataLayer();
    dl.init([{ id: 'user', type: 'store', does: 'user', properties: {} }]);
    dl.write('user', { profile: { name: 'Sara' } });

    const piece: AppPiece = { id: 'p', type: 'function', does: 'test', properties: { params: { name: '{{user.profile.name}}' } } };
    const result = resolvePieceParams(piece, dl as unknown as DL);
    expect(result.name).toBe('Sara');
  });

  it('returns undefined for missing store', () => {
    const dl = new DataLayer();
    const piece: AppPiece = { id: 'p', type: 'function', does: 'test', properties: { params: { val: '{{ghost.field}}' } } };
    const result = resolvePieceParams(piece, dl as unknown as DL);
    expect(result.val).toBeUndefined();
  });

  it('flow config overrides piece params', () => {
    const dl = new DataLayer() as unknown as DL;
    const piece: AppPiece = { id: 'p', type: 'function', does: 'test', properties: { params: { scope: 'screen' } } };
    const flowConfig = { 'p': { scope: 'global' } };
    const result = resolvePieceParams(piece, dl, flowConfig);
    expect(result.scope).toBe('global');
  });

  it('non-string values pass through unchanged', () => {
    const dl = new DataLayer() as unknown as DL;
    const piece: AppPiece = { id: 'p', type: 'function', does: 'test', properties: { params: { flag: true, num: 42, obj: { a: 1 } } } };
    const result = resolvePieceParams(piece, dl);
    expect(result.flag).toBe(true);
    expect(result.num).toBe(42);
    expect(result.obj).toEqual({ a: 1 });
  });

  it('resolves value function directly', () => {
    const dl = new DataLayer();
    dl.init([{ id: 's', type: 'store', does: 's', properties: {} }]);
    dl.write('s', { x: 10 });

    expect(resolveValue('{{s.x}}', dl as unknown as DL)).toBe(10);
    expect(resolveValue('plain string', dl as unknown as DL)).toBe('plain string');
    expect(resolveValue(42, dl as unknown as DL)).toBe(42);
  });
});
