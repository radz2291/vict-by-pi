import { describe, it, expect } from 'vitest';
import { resolveTemplates, getNestedValue } from '../src/resolve-templates.js';

describe('resolveTemplates', () => {
  it('resolves a simple template in a string', () => {
    const result = resolveTemplates('user-{{userId}}', { userId: 'abc123' });
    expect(result).toBe('user-abc123');
  });

  it('resolves templates in an object', () => {
    const result = resolveTemplates(
      { table: 'messages_{{conversationId}}', limit: 10 },
      { conversationId: 'conv-1' }
    );
    expect(result).toEqual({ table: 'messages_conv-1', limit: 10 });
  });

  it('resolves templates in nested objects', () => {
    const result = resolveTemplates(
      { filter: { conversation_id: '{{convId}}', status: 'active' } },
      { convId: 'conv-42' }
    );
    expect(result).toEqual({ filter: { conversation_id: 'conv-42', status: 'active' } });
  });

  it('resolves templates in arrays', () => {
    const result = resolveTemplates(
      ['{{a}}', '{{b}}', 'static'],
      { a: 'alpha', b: 'beta' }
    );
    expect(result).toEqual(['alpha', 'beta', 'static']);
  });

  it('keeps template literal when payload field is missing', () => {
    const result = resolveTemplates('{{missing}}', { other: 'value' });
    expect(result).toBe('{{missing}}');
  });

  it('resolves nested dot-path templates', () => {
    const result = resolveTemplates('{{user.id}}', { user: { id: 42 } });
    expect(result).toBe('42');
  });

  it('resolves multiple templates in one string', () => {
    const result = resolveTemplates('{{a}}-{{b}}', { a: 'hello', b: 'world' });
    expect(result).toBe('hello-world');
  });

  it('passes through non-template strings unchanged', () => {
    const result = resolveTemplates('no templates here', {});
    expect(result).toBe('no templates here');
  });

  it('passes through numbers unchanged', () => {
    const result = resolveTemplates(42, { x: 1 });
    expect(result).toBe(42);
  });

  it('passes through booleans unchanged', () => {
    const result = resolveTemplates(true, {});
    expect(result).toBe(true);
  });

  it('passes through null unchanged', () => {
    const result = resolveTemplates(null, {});
    expect(result).toBe(null);
  });

  it('resolves deep nested filter objects (query use case)', () => {
    const filter = {
      conversation_id: '{{conversationId}}',
      created_at: { gt: '{{afterTimestamp}}' },
      status: 'active',
    };
    const payload = { conversationId: 'conv-1', afterTimestamp: '2024-01-01' };
    const result = resolveTemplates(filter, payload);
    expect(result).toEqual({
      conversation_id: 'conv-1',
      created_at: { gt: '2024-01-01' },
      status: 'active',
    });
  });

  describe('payload. prefix stripping', () => {
    it('resolves {{payload.field}} the same as {{field}}', () => {
      const result = resolveTemplates(
        '{{payload.conversationId}}',
        { conversationId: 'conv-1' }
      );
      expect(result).toBe('conv-1');
    });

    it('resolves {{payload.field}} in filter objects', () => {
      const result = resolveTemplates(
        { conversation_id: '{{payload.conversationId}}' },
        { conversationId: 'conv-1' }
      );
      expect(result).toEqual({ conversation_id: 'conv-1' });
    });

    it('resolves {{payload.nested.field}} for nested objects', () => {
      const result = resolveTemplates(
        '{{payload.user.id}}',
        { user: { id: 'alice' } }
      );
      expect(result).toBe('alice');
    });

    it('keeps {{payload.field}} literal when field is missing', () => {
      const result = resolveTemplates(
        '{{payload.missing}}',
        { other: 'value' }
      );
      expect(result).toBe('{{payload.missing}}');
    });

    it('resolves mixed {{payload.x}} and {{y}} in same string', () => {
      const result = resolveTemplates(
        '{{payload.a}}-{{b}}',
        { a: 'hello', b: 'world' }
      );
      expect(result).toBe('hello-world');
    });
  });
});

describe('getNestedValue', () => {
  it('gets a top-level value', () => {
    expect(getNestedValue({ a: 1 }, 'a')).toBe(1);
  });

  it('gets a nested value', () => {
    expect(getNestedValue({ a: { b: { c: 42 } } }, 'a.b.c')).toBe(42);
  });

  it('returns undefined for missing path', () => {
    expect(getNestedValue({ a: 1 }, 'b')).toBe(undefined);
  });

  it('returns undefined for partial path', () => {
    expect(getNestedValue({ a: { b: 1 } }, 'a.c')).toBe(undefined);
  });

  it('returns undefined for null object', () => {
    expect(getNestedValue(null, 'a')).toBe(undefined);
  });
});