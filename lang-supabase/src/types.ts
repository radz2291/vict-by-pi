// ============================================================
// TYPES — @vict/lang-supabase
// ============================================================
//
// Language-specific interfaces for the Supabase grammar.
// Imports only from @vict/engine (shared vocabulary).

import type { EngineEdge } from '@vict/engine';

// ── Piece ────────────────────────────────────────────────────
//
// A Supabase piece with its configuration from blueprint YAML.

export interface SupabasePiece {
  id: string;
  type: string;               // query | mutation | realtime | auth-hook | storage
  does: string;
  properties: Record<string, any>;
}

// ── Processor Context ────────────────────────────────────────
//
// What each processor receives beyond (node, payload).
// Built by grammar.ts inside processNode().

export interface SupabaseContext {
  pieces: Map<string, SupabasePiece>;
  getOutgoing: (nodeId: string) => EngineEdge[];
  getIncoming: (nodeId: string) => EngineEdge[];
  client: SupabaseClientLike | null;
  offline: boolean;
  emitEvent: (event: any) => void;
}

// ── Supabase Client Interface ────────────────────────────────
//
// Minimal interface describing what we call on the client.
// The real @supabase/supabase-js client satisfies this.
// Our offline mock also satisfies this.

export interface SupabaseClientLike {
  from(table: string): any;
  auth: {
    getSession(): Promise<any>;
    getUser(jwt?: string): Promise<any>;
  };
  storage: {
    from(bucket: string): any;
  };
  channel(name: string): any;
  removeAllChannels(): Promise<any>;
  getChannels(): any[];
}

// ── Output Contracts ─────────────────────────────────────────

export interface QueryResult {
  data: any[] | Record<string, any> | null;
  count: number;
  error?: string;
}

export interface MutationResult {
  data: any;
  status: number;
  error?: string;
}

export interface RealtimeEvent {
  event: string;        // INSERT | UPDATE | DELETE
  table: string;
  new?: Record<string, any>;
  old?: Record<string, any>;
  schema: string;
  skipped?: boolean;
}

export interface AuthEvent {
  event: string;        // INITIAL_SESSION | SIGNED_IN | SIGNED_OUT | etc.
  user: Record<string, any> | null;
  session?: Record<string, any> | null;
  skipped?: boolean;
}

export interface StorageResult {
  data: any;
  path?: string;
  metadata?: Record<string, any>;
  error?: string;
}