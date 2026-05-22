// ============================================================
// SHAPE CHECKER TESTS — Contract shape validation
// ============================================================

import { describe, it, expect } from 'vitest';
import { ShapeChecker } from '../src/shape-checker.js';
import type { ContractShape } from '../src/types.js';

const checker = new ShapeChecker();

// ── isCompatible ────────────────────────────────────────────

describe('ShapeChecker.isCompatible', () => {
  it('exact match → compatible', () => {
    const shape: ContractShape = {
      fields: [
        { name: 'id', type: 'string', required: true },
        { name: 'count', type: 'number', required: false },
      ],
    };

    const result = checker.isCompatible(shape, shape);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('extra fields in source → compatible (consumer ignores extras)', () => {
    const source: ContractShape = {
      fields: [
        { name: 'id', type: 'string', required: true },
        { name: 'extra', type: 'string', required: false },
      ],
    };
    const target: ContractShape = {
      fields: [
        { name: 'id', type: 'string', required: true },
      ],
    };

    const result = checker.isCompatible(source, target);
    expect(result.valid).toBe(true);
  });

  it('missing required field → incompatible', () => {
    const source: ContractShape = {
      fields: [
        { name: 'id', type: 'string', required: true },
      ],
    };
    const target: ContractShape = {
      fields: [
        { name: 'id', type: 'string', required: true },
        { name: 'status', type: 'string', required: true },
      ],
    };

    const result = checker.isCompatible(source, target);
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].field).toBe('status');
    expect(result.errors[0].message).toContain('Missing required field');
  });

  it('missing optional field → compatible', () => {
    const source: ContractShape = {
      fields: [
        { name: 'id', type: 'string', required: true },
      ],
    };
    const target: ContractShape = {
      fields: [
        { name: 'id', type: 'string', required: true },
        { name: 'optional', type: 'string', required: false },
      ],
    };

    const result = checker.isCompatible(source, target);
    expect(result.valid).toBe(true);
  });

  it('type mismatch → incompatible', () => {
    const source: ContractShape = {
      fields: [
        { name: 'id', type: 'number', required: true },
      ],
    };
    const target: ContractShape = {
      fields: [
        { name: 'id', type: 'string', required: true },
      ],
    };

    const result = checker.isCompatible(source, target);
    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('type mismatch');
    expect(result.errors[0].message).toContain('string');
    expect(result.errors[0].message).toContain('number');
  });

  it('empty contracts → compatible', () => {
    const empty: ContractShape = { fields: [] };
    const result = checker.isCompatible(empty, empty);
    expect(result.valid).toBe(true);
  });

  it('enum constraint — source missing enum → incompatible', () => {
    const source: ContractShape = {
      fields: [
        { name: 'status', type: 'string', required: true },
      ],
    };
    const target: ContractShape = {
      fields: [
        { name: 'status', type: 'string', required: true, values: ['ok', 'err'] },
      ],
    };

    const result = checker.isCompatible(source, target);
    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('no enum constraint');
  });

  it('enum constraint — source has same enum → compatible', () => {
    const shape: ContractShape = {
      fields: [
        { name: 'status', type: 'string', required: true, values: ['ok', 'err'] },
      ],
    };
    const result = checker.isCompatible(shape, shape);
    expect(result.valid).toBe(true);
  });

  it('array element type mismatch → incompatible', () => {
    const source: ContractShape = {
      fields: [
        { name: 'items', type: 'array', required: true, of: 'string' },
      ],
    };
    const target: ContractShape = {
      fields: [
        { name: 'items', type: 'array', required: true, of: 'number' },
      ],
    };

    const result = checker.isCompatible(source, target);
    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('element type mismatch');
  });

  it('multiple missing fields → all reported', () => {
    const source: ContractShape = { fields: [] };
    const target: ContractShape = {
      fields: [
        { name: 'a', type: 'string', required: true },
        { name: 'b', type: 'number', required: true },
        { name: 'c', type: 'boolean', required: true },
      ],
    };

    const result = checker.isCompatible(source, target);
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(3);
    expect(result.errors.map(e => e.field).sort()).toEqual(['a', 'b', 'c']);
  });
});

// ── validate ────────────────────────────────────────────────

describe('ShapeChecker.validate', () => {
  it('valid value against matching contract → valid', () => {
    const contract: ContractShape = {
      fields: [
        { name: 'name', type: 'string', required: true },
        { name: 'age', type: 'number', required: true },
      ],
    };

    const result = checker.validate({ name: 'Alice', age: 30 }, contract);
    expect(result.valid).toBe(true);
  });

  it('missing required field → invalid with field name', () => {
    const contract: ContractShape = {
      fields: [
        { name: 'name', type: 'string', required: true },
      ],
    };

    const result = checker.validate({}, contract);
    expect(result.valid).toBe(false);
    expect(result.errors[0].field).toBe('name');
    expect(result.errors[0].message).toContain('Missing required field');
  });

  it('null value → reports missing required fields', () => {
    const contract: ContractShape = {
      fields: [
        { name: 'id', type: 'string', required: true },
      ],
    };

    const result = checker.validate(null, contract);
    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('Missing required field');
  });

  it('array value instead of object → invalid', () => {
    const contract: ContractShape = {
      fields: [
        { name: 'id', type: 'string', required: true },
      ],
    };

    const result = checker.validate([1, 2, 3], contract);
    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('Expected object');
  });

  it('field type mismatch → invalid', () => {
    const contract: ContractShape = {
      fields: [
        { name: 'count', type: 'number', required: true },
      ],
    };

    const result = checker.validate({ count: 'not a number' }, contract);
    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('expected number');
  });

  it('enum value not in allowed list → invalid', () => {
    const contract: ContractShape = {
      fields: [
        { name: 'status', type: 'string', required: true, values: ['ok', 'err'] },
      ],
    };

    const result = checker.validate({ status: 'pending' }, contract);
    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('pending');
    expect(result.errors[0].message).toContain('not in allowed values');
  });

  it('optional field missing → valid', () => {
    const contract: ContractShape = {
      fields: [
        { name: 'id', type: 'string', required: true },
        { name: 'label', type: 'string', required: false },
      ],
    };

    const result = checker.validate({ id: 'x' }, contract);
    expect(result.valid).toBe(true);
  });

  it('extra fields not in contract → valid', () => {
    const contract: ContractShape = {
      fields: [
        { name: 'id', type: 'string', required: true },
      ],
    };

    const result = checker.validate({ id: 'x', bonus: true }, contract);
    expect(result.valid).toBe(true);
  });

  it('boolean field type check', () => {
    const contract: ContractShape = {
      fields: [
        { name: 'active', type: 'boolean', required: true },
      ],
    };

    expect(checker.validate({ active: true }, contract).valid).toBe(true);
    expect(checker.validate({ active: 'yes' }, contract).valid).toBe(false);
  });

  it('array field type check', () => {
    const contract: ContractShape = {
      fields: [
        { name: 'items', type: 'array', required: true },
      ],
    };

    expect(checker.validate({ items: [1, 2] }, contract).valid).toBe(true);
    expect(checker.validate({ items: 'not array' }, contract).valid).toBe(false);
  });

  it('object field type check', () => {
    const contract: ContractShape = {
      fields: [
        { name: 'meta', type: 'object', required: true },
      ],
    };

    expect(checker.validate({ meta: { key: 'val' } }, contract).valid).toBe(true);
    expect(checker.validate({ meta: [1, 2] }, contract).valid).toBe(false);
    expect(checker.validate({ meta: 'string' }, contract).valid).toBe(false);
  });
});

// ── Chain validation (source output → wire carries → target input) ──

describe('ShapeChecker chain validation', () => {
  it('all links match → chain valid', () => {
    const signalShape: ContractShape = {
      fields: [
        { name: 'text', type: 'string', required: true },
        { name: 'sender', type: 'string', required: true },
      ],
    };

    // source output → wire carries: exact match
    const r1 = checker.isCompatible(signalShape, signalShape);
    expect(r1.valid).toBe(true);

    // wire carries → target input: exact match
    const r2 = checker.isCompatible(signalShape, signalShape);
    expect(r2.valid).toBe(true);
  });

  it('source output compatible with wire carries, but wire incompatible with target input → chain invalid', () => {
    const sourceOutput: ContractShape = {
      fields: [
        { name: 'text', type: 'string', required: true },
      ],
    };

    const wireCarries: ContractShape = {
      fields: [
        { name: 'text', type: 'string', required: true },
      ],
    };

    const targetInput: ContractShape = {
      fields: [
        { name: 'text', type: 'string', required: true },
        { name: 'timestamp', type: 'string', required: true },
      ],
    };

    // source → wire: compatible
    expect(checker.isCompatible(sourceOutput, wireCarries).valid).toBe(true);

    // wire → target: incompatible (missing timestamp)
    const result = checker.isCompatible(wireCarries, targetInput);
    expect(result.valid).toBe(false);
    expect(result.errors[0].field).toBe('timestamp');
  });

  it('extended contract satisfies base contract (child → parent)', () => {
    const base: ContractShape = {
      fields: [
        { name: 'items', type: 'array', required: true },
        { name: 'customer', type: 'string', required: true },
      ],
    };

    const extended: ContractShape = {
      fields: [
        { name: 'items', type: 'array', required: true },
        { name: 'customer', type: 'string', required: true },
        { name: 'id', type: 'string', required: true },
        { name: 'total', type: 'number', required: true },
      ],
    };

    // Extended satisfies base (has all base fields + more)
    expect(checker.isCompatible(extended, base).valid).toBe(true);

    // Base does NOT satisfy extended (missing id, total)
    const reverse = checker.isCompatible(base, extended);
    expect(reverse.valid).toBe(false);
    expect(reverse.errors.map(e => e.field).sort()).toEqual(['id', 'total']);
  });
});
