// ============================================================
// @vict/lang-supabase — Public API
// ============================================================

export { SupabaseGrammar, createLanguage } from './grammar.js';
export type { SupabasePiece, SupabaseContext, SupabaseClientLike, QueryResult, MutationResult, RealtimeEvent, AuthEvent, StorageResult } from './types.js';
export { resolveTemplates, getNestedValue } from './resolve-templates.js';
export { createClient } from './client.js';
export type { ClientConfig, ClientResult } from './client.js';