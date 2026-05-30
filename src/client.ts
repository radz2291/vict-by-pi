// ============================================================
// CLIENT — Supabase client creation (real or offline mock)
// ============================================================
//
// Creates a SupabaseClientLike from app.yaml config.
// Without url/key, returns null and sets offline=true.
// The offline mock is not a client — processors check ctx.offline
// and return mock data directly.

import type { SupabaseClientLike } from './types.js';

export interface ClientConfig {
  url?: string;
  key?: string;
  [prop: string]: any;
}

export interface ClientResult {
  client: SupabaseClientLike | null;
  offline: boolean;
}

/**
 * Create a Supabase client or return offline mode.
 *
 * - If both url and key are provided: create a real client
 * - Otherwise: return null client + offline=true
 *
 * The @supabase/supabase-js package is an optional peer dependency.
 * If it's not installed and url/key are provided, fall back to offline.
 */
export async function createClient(config: ClientConfig): Promise<ClientResult> {
  // Priority: config (app.yaml) > environment variables > offline
  // Defense-in-depth: detect unresolved ${...} templates from app.yaml
  // and treat them as missing, falling back to env vars.
  let url = config.url;
  if (url && /^\$\{.*\}$/.test(url)) {
    url = undefined;
  }
  if (!url) url = process.env.SUPABASE_URL;

  let key = config.key;
  if (key && /^\$\{.*\}$/.test(key)) {
    key = undefined;
  }
  if (!key) key = process.env.SUPABASE_ANON_KEY;

  if (!url || !key) {
    return { client: null, offline: true };
  }

  try {
    // @ts-ignore — optional dependency, may not be installed
    const { createClient } = await import('@supabase/supabase-js');
    const client = createClient(url, key, {
      auth: {
        autoRefreshToken: true,
        persistSession: false,
      },
    });
    return { client, offline: false };
  } catch {
    // @supabase/supabase-js not installed — fall back to offline
    return { client: null, offline: true };
  }
}