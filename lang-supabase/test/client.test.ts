import { describe, it, expect } from 'vitest';
import { createClient } from '../src/client.js';

describe('client creation', () => {
  it('returns offline mode when url is missing', async () => {
    const result = await createClient({ key: 'test-key' });
    expect(result.client).toBe(null);
    expect(result.offline).toBe(true);
  });

  it('returns offline mode when key is missing', async () => {
    const result = await createClient({ url: 'https://test.supabase.co' });
    expect(result.client).toBe(null);
    expect(result.offline).toBe(true);
  });

  it('returns offline mode when both url and key are missing', async () => {
    const result = await createClient({});
    expect(result.client).toBe(null);
    expect(result.offline).toBe(true);
  });

  it('creates a real client when @supabase/supabase-js is installed and credentials are provided', async () => {
    // With the package installed and credentials present, we get a real client
    const result = await createClient({
      url: 'https://test.supabase.co',
      key: 'test-key',
    });
    expect(result.offline).toBe(false);
    expect(result.client).not.toBe(null);
  });

  it('falls back to offline when credentials come from env vars but are missing', async () => {
    // Clear env vars for this test
    const origUrl = process.env.SUPABASE_URL;
    const origKey = process.env.SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;

    const result = await createClient({});  // no config, no env vars
    expect(result.client).toBe(null);
    expect(result.offline).toBe(true);

    // Restore
    if (origUrl) process.env.SUPABASE_URL = origUrl;
    if (origKey) process.env.SUPABASE_ANON_KEY = origKey;
  });

  it('detects unresolved ${...} template in url and falls back to env', async () => {
    const origUrl = process.env.SUPABASE_URL;
    const origKey = process.env.SUPABASE_ANON_KEY;
    process.env.SUPABASE_URL = 'https://fallback.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'fallback-key';

    const result = await createClient({
      url: '${SUPABASE_URL}',  // unresolved template — should fall back
      key: 'real-key',
    });
    expect(result.offline).toBe(false);
    expect(result.client).not.toBe(null);

    // Restore
    if (origUrl) process.env.SUPABASE_URL = origUrl;
    else delete process.env.SUPABASE_URL;
    if (origKey) process.env.SUPABASE_ANON_KEY = origKey;
    else delete process.env.SUPABASE_ANON_KEY;
  });

  it('detects unresolved ${...} template in key and falls back to env', async () => {
    const origUrl = process.env.SUPABASE_URL;
    const origKey = process.env.SUPABASE_ANON_KEY;
    process.env.SUPABASE_URL = 'https://fallback.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'fallback-key';

    const result = await createClient({
      url: 'https://test.supabase.co',
      key: '${SUPABASE_ANON_KEY}',  // unresolved template — should fall back
    });
    expect(result.offline).toBe(false);
    expect(result.client).not.toBe(null);

    // Restore
    if (origUrl) process.env.SUPABASE_URL = origUrl;
    else delete process.env.SUPABASE_URL;
    if (origKey) process.env.SUPABASE_ANON_KEY = origKey;
    else delete process.env.SUPABASE_ANON_KEY;
  });

  it('goes offline when both url and key are unresolved templates with no env', async () => {
    const origUrl = process.env.SUPABASE_URL;
    const origKey = process.env.SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;

    const result = await createClient({
      url: '${SUPABASE_URL}',
      key: '${SUPABASE_ANON_KEY}',
    });
    expect(result.client).toBe(null);
    expect(result.offline).toBe(true);

    // Restore
    if (origUrl) process.env.SUPABASE_URL = origUrl;
    if (origKey) process.env.SUPABASE_ANON_KEY = origKey;
  });
});