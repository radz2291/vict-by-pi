// ============================================================
// TYPES — The grammar's vocabulary (v2 — YAML-driven)
// ============================================================
//
// Grammar types driven by grammar.yaml data.
// AppPiece uses a generic properties map — no typed fields.

// ── Piece ───────────────────────────────────────────────────

export interface AppPiece {
  id: string;
  type: string;               // set by grammar.yaml
  does: string;
  properties: Record<string, any>;  // all type-specific fields
  contains?: string[];
  bin?: string;
}

// ── Connection ──────────────────────────────────────────────

export interface AppConnection {
  from: string;
  to: string;
  carries: string;
  on?: string;
}

// ── Flow ────────────────────────────────────────────────────

export interface AppFlow {
  name: string;
  does: string;
  connections: AppConnection[];
  config?: Record<string, Record<string, any>>;
}

// ── Effect ──────────────────────────────────────────────────

export interface AppEffect {
  on: string;
  type: string;
  handler: string;
  rule: string;
}

// ── Write Intents ───────────────────────────────────────────

export type WriteIntent =
  | { intent: 'replace-all'; items: any[] }
  | { intent: 'delete'; id: string }
  | { intent: 'update'; id: string; changes: Record<string, any> }
  | { intent: 'upsert'; data: any }
  | { intent: 'append'; data: any };

export function parseWriteIntent(payload: any): WriteIntent | null {
  if (!payload || typeof payload !== 'object') return null;

  if (payload.intent) {
    switch (payload.intent) {
      case 'replace-all':
        if (payload.items) return { intent: 'replace-all', items: payload.items };
        break;
      case 'delete':
        if (payload.id) return { intent: 'delete', id: payload.id };
        break;
      case 'update':
        if (payload.id) return { intent: 'update', id: payload.id, changes: payload.changes ?? {} };
        break;
      case 'upsert':
        if (payload.data) return { intent: 'upsert', data: payload.data };
        break;
      case 'append':
        if (payload.data) return { intent: 'append', data: payload.data };
        break;
    }
  }

  return null;
}

// ── Handlers ────────────────────────────────────────────────

export type FunctionHandler = (input: any, context: HandlerContext) => Promise<any>;

export type EffectHandler = (input: any) => Promise<EffectResult>;

export interface ExternalHandler {
  request?: (operation: string, payload: any) => Promise<any>;
  subscribe?: (channel: string, callback: (data: any) => void) => void;
  unsubscribe?: (channel: string) => void;
}

export interface HandlerContext {
  dataLayer: DataLayer;
}

export interface EffectResult {
  pass: boolean;
  error?: string;
}

// ── Data Store ──────────────────────────────────────────────

export interface IDataStore<T> {
  get(): T;
  set(value: T): void;
  update(updater: (current: T) => T): void;
  subscribe(listener: (value: T) => void): () => void;
}

export type DataStoreFactory = (pieceId: string, persist: string, initial: any[]) => IDataStore<any[]>;

// ── Data Layer (forward reference) ──────────────────────────

export interface DataLayer {
  read(pieceId: string): any[];
  write(pieceId: string, data: any): void;
  remove(pieceId: string, id: string): void;
  clear(pieceId: string): void;
  update(pieceId: string, id: string, changes: any): void;
  setAll(pieceId: string, items: any[]): void;
  getStore(pieceId: string): IDataStore<any[]> | undefined;
  init(pieces: AppPiece[]): void;
  executeWriteIntent(pieceId: string, intent: WriteIntent): void;
}

// ── Processor Context ───────────────────────────────────────

export interface ProcessorContext {
  pieces: Map<string, AppPiece>;
  flows: Map<string, AppFlow>;
  effects: Map<string, AppEffect[]>;
  dataLayer: DataLayer;
  handlerRegistry: HandlerRegistry;
  effectRunner: EffectRunner;
  getOutgoing: (nodeId: string) => any[];
  emitEvent: (event: GrammarEvent) => void;
  executionFlow: string | null;
}

// ── Grammar Events ──────────────────────────────────────────

export type GrammarEventType =
  | 'navigation-request'
  | 'loading'
  | 'streaming'
  | 'data-written'
  | 'function-complete';

export interface GrammarEvent {
  type: GrammarEventType;
  pieceId: string;
  payload?: any;
  error?: string;
}

// ── Handler Registry (forward reference) ────────────────────

export interface HandlerRegistry {
  getHandler(name: string): FunctionHandler | undefined;
  getEffectHandler(name: string): EffectHandler | undefined;
  getExternal(name: string): ExternalHandler | undefined;
}

// ── Effect Runner (forward reference) ───────────────────────

export interface EffectRunner {
  runPreEffects(pieceId: string, payload: any): Promise<{ pass: boolean; error?: string }>;
  checkCache(pieceId: string): any | null;
  storeCache(pieceId: string, result: any): void;
  runErrorEffect(pieceId: string, error: any): Promise<void>;
  hasLoadingEffect(pieceId: string): boolean;
  hasCachingEffect(pieceId: string): boolean;
}
