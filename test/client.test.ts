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
});