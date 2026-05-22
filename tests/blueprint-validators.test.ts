// ============================================================
// VALIDATORS TEST — Structural validation
// ============================================================

import { describe, it, expect } from 'vitest';
import {
  validatePieceStructure,
  validateDuplicateIds,
  validateConnectionReferences,
  validateComposition,
  validateStructure,
} from '../src/blueprint-validators.js';
import type { AppPiece, AppConnection } from '../src/types.js';

// ── validatePieceStructure ──────────────────────────────────

describe('validatePieceStructure', () => {
  it('accepts valid piece', () => {
    const piece = { id: 'tap', type: 'source', does: 'Tap', properties: {} };
    const errors = validatePieceStructure(piece);
    expect(errors).toHaveLength(0);
  });

  it('rejects missing id', () => {
    const piece = { type: 'source', does: 'Tap', properties: {} };
    const errors = validatePieceStructure(piece);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('id');
  });

  it('rejects missing type', () => {
    const piece = { id: 'tap', does: 'Tap', properties: {} };
    const errors = validatePieceStructure(piece);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('type');
  });

  it('rejects missing does', () => {
    const piece = { id: 'tap', type: 'source', properties: {} };
    const errors = validatePieceStructure(piece);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('does');
  });

  it('rejects all three missing', () => {
    const errors = validatePieceStructure({});
    expect(errors).toHaveLength(3);
  });
});

// ── validateDuplicateIds ────────────────────────────────────

describe('validateDuplicateIds', () => {
  it('accepts unique IDs', () => {
    const pieces: AppPiece[] = [
      { id: 'a', type: 'source', does: 'A', properties: {} },
      { id: 'b', type: 'function', does: 'B', properties: {} },
    ];
    const errors = validateDuplicateIds(pieces);
    expect(errors).toHaveLength(0);
  });

  it('rejects duplicate IDs', () => {
    const pieces: AppPiece[] = [
      { id: 'a', type: 'source', does: 'A', properties: {} },
      { id: 'a', type: 'function', does: 'B', properties: {} },
    ];
    const errors = validateDuplicateIds(pieces);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('Duplicate');
  });
});

// ── validateConnectionReferences ────────────────────────────

describe('validateConnectionReferences', () => {
  it('accepts valid references', () => {
    const conns: AppConnection[] = [
      { from: 'a', to: 'b', carries: 'data' },
    ];
    const errors = validateConnectionReferences(conns, new Set(['a', 'b']), 'test-flow');
    expect(errors).toHaveLength(0);
  });

  it('rejects unknown from', () => {
    const conns: AppConnection[] = [
      { from: 'x', to: 'b', carries: 'data' },
    ];
    const errors = validateConnectionReferences(conns, new Set(['b']), 'test-flow');
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('From');
  });

  it('rejects unknown to', () => {
    const conns: AppConnection[] = [
      { from: 'a', to: 'x', carries: 'data' },
    ];
    const errors = validateConnectionReferences(conns, new Set(['a']), 'test-flow');
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('To');
  });

  it('rejects missing carries', () => {
    const conns: AppConnection[] = [
      { from: 'a', to: 'b', carries: '' },
    ];
    const errors = validateConnectionReferences(conns, new Set(['a', 'b']), 'test-flow');
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('carries');
  });
});

// ── validateComposition ─────────────────────────────────────

describe('validateComposition', () => {
  it('accepts composition of same type', () => {
    const pieces: AppPiece[] = [
      { id: 'parent', type: 'function', does: 'Parent', properties: {}, contains: ['child'] },
      { id: 'child', type: 'function', does: 'Child', properties: {} },
    ];
    const map = new Map(pieces.map(p => [p.id, p]));
    const errors = validateComposition(pieces, map);
    expect(errors).toHaveLength(0);
  });

  it('rejects composition of different type', () => {
    const pieces: AppPiece[] = [
      { id: 'parent', type: 'function', does: 'Parent', properties: {}, contains: ['child'] },
      { id: 'child', type: 'source', does: 'Child', properties: {} },
    ];
    const map = new Map(pieces.map(p => [p.id, p]));
    const errors = validateComposition(pieces, map);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('composition requires same type');
  });
});

// ── validateStructure (full) ────────────────────────────────

describe('validateStructure', () => {
  it('accepts valid blueprint', () => {
    const pieces: AppPiece[] = [
      { id: 'tap', type: 'source', does: 'Tap', properties: {} },
      { id: 'process', type: 'function', does: 'Process', properties: {} },
    ];
    const flows = [{ name: 'test', connections: [{ from: 'tap', to: 'process', carries: 'data' }] }];
    const errors = validateStructure(pieces, flows);
    expect(errors).toHaveLength(0);
  });

  it('skips reference checks when asked', () => {
    const pieces: AppPiece[] = [
      { id: 'tap', type: 'source', does: 'Tap', properties: {} },
    ];
    // Connection references 'process' which doesn't exist — but we skip check
    const flows = [{ name: 'test', connections: [{ from: 'tap', to: 'process', carries: 'data' }] }];
    const errors = validateStructure(pieces, flows, true);
    expect(errors).toHaveLength(0);
  });
});
