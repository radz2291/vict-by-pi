// ============================================================
// CONFIG RESOLVER TESTS — ${ENV_VAR} pattern resolution
// ============================================================
//
// Tests that the CLI resolves environment variable references
// in language config before passing to factories.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { resolveConfigEnvVars } from '../src/config-resolver.js';

describe('resolveConfigEnvVars', () => {
  const originalEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    // Save originals
    originalEnv.SUPABASE_URL = process.env.SUPABASE_URL;
    originalEnv.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
    originalEnv.MY_CUSTOM_VAR = process.env.MY_CUSTOM_VAR;
    originalEnv.API_SECRET = process.env.API_SECRET;
  });

  afterEach(() => {
    // Restore
    for (const [key, val] of Object.entries(originalEnv)) {
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
  });

  it('resolves a single ${VAR} in a string value', () => {
    process.env.SUPABASE_URL = 'https://myproject.supabase.co';
    const result = resolveConfigEnvVars({ url: '${SUPABASE_URL}' });
    expect(result).toEqual({ url: 'https://myproject.supabase.co' });
  });

  it('resolves multiple ${VAR} patterns in one config', () => {
    process.env.SUPABASE_URL = 'https://myproject.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'abc123key';
    const result = resolveConfigEnvVars({
      url: '${SUPABASE_URL}',
      key: '${SUPABASE_ANON_KEY}',
    });
    expect(result).toEqual({
      url: 'https://myproject.supabase.co',
      key: 'abc123key',
    });
  });

  it('resolves ${VAR} embedded in a larger string', () => {
    process.env.MY_CUSTOM_VAR = 'hello';
    const result = resolveConfigEnvVars({ prefix: 'prefix-${MY_CUSTOM_VAR}-suffix' });
    expect(result).toEqual({ prefix: 'prefix-hello-suffix' });
  });

  it('keeps original value when env var is not set', () => {
    delete process.env.SUPABASE_URL;
    const result = resolveConfigEnvVars({ url: '${SUPABASE_URL}' });
    expect(result).toEqual({ url: '${SUPABASE_URL}' });
  });

  it('passes through non-string values unchanged', () => {
    process.env.MY_CUSTOM_VAR = '42';
    const result = resolveConfigEnvVars({
      count: 42,
      enabled: true,
      nested: { a: 1 },
      nothing: null,
    });
    expect(result).toEqual({
      count: 42,
      enabled: true,
      nested: { a: 1 },
      nothing: null,
    });
  });

  it('returns undefined for undefined input', () => {
    const result = resolveConfigEnvVars(undefined);
    expect(result).toBe(undefined);
  });

  it('returns empty object for empty config', () => {
    const result = resolveConfigEnvVars({});
    expect(result).toEqual({});
  });

  it('does not resolve patterns without ${} syntax', () => {
    process.env.SUPABASE_URL = 'https://myproject.supabase.co';
    const result = resolveConfigEnvVars({ url: 'SUPABASE_URL' });
    expect(result).toEqual({ url: 'SUPABASE_URL' });
  });

  it('resolves mixed: some vars set, some not', () => {
    process.env.SUPABASE_URL = 'https://myproject.supabase.co';
    delete process.env.API_SECRET;
    const result = resolveConfigEnvVars({
      url: '${SUPABASE_URL}',
      secret: '${API_SECRET}',
      plain: 'static-value',
    });
    expect(result).toEqual({
      url: 'https://myproject.supabase.co',
      secret: '${API_SECRET}',
      plain: 'static-value',
    });
  });
});
