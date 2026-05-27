// ============================================================
// TYPES — The grammar's vocabulary
// ============================================================
//
// Contains both grammar types (processors, handlers, data layer)
// and parser types (parsed YAML structures). The grammar owns
// its YAML format — parsing is part of the grammar.

import type {
  BlueprintDefinition,
  NodeDefinition,
  EdgeDefinition,
} from '@vict/engine';

// ── Piece ───────────────────────────────────────────────────

export interface AppPiece {
  id: string;
  type: string;
  does: string;
  properties: Record<string, any>;
  contains?: string[];
  bin?: string;
  /** Optional input contract name */
  input?: string;
  /** Optional output contract name */
  output?: string;
}

// ── Connection ──────────────────────────────────────────────

export interface AppConnection {
  from: string;
  to: string;
  carries?: string;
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
  stateManager: StateManager;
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

// ── State Manager (forward reference) ──────────────────────

export interface StateManager {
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
  stateManager: StateManager;
  handlerRegistry: HandlerRegistry;
  effectRunner: EffectRunnerInterface;
  getOutgoing: (nodeId: string) => any[];
  getIncoming: (nodeId: string) => any[];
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

// ── Effect Runner interface ──────────────────────────────────
// The class is in effects.ts. This interface is for type-only contexts.
// Use EffectRunner (the class) when you need the class itself.

export interface EffectRunnerInterface {
  runPreEffects(pieceId: string, payload: any): Promise<{ pass: boolean; error?: string } | null>;
  checkCache(pieceId: string): any | null;
  storeCache(pieceId: string, result: any): void;
  runErrorEffect(pieceId: string, error: any): Promise<void>;
  hasLoadingEffect(pieceId: string): boolean;
  hasCachingEffect(pieceId: string): boolean;
}

// ── Parsed Grammar (from YAML) ──────────────────────────────

export interface ParsedGrammar {
  id: string;
  types: GrammarTypeDefinition[];
  effectTypes: GrammarEffectDefinition[];
  validConnections: [string, string][];
  /** Contract definitions from grammar.yaml */
  contracts: ContractDefinition[];
}

export interface GrammarTypeDefinition {
  name: string;
  description: string;
  connectsTo: string[];
  properties: GrammarPropertyDefinition[];
  processor: string;
}

export interface GrammarPropertyDefinition {
  name: string;
  description?: string;
  values?: string[];
  type?: string;            // 'composition' | 'map' | undefined (scalar)
}

export interface GrammarEffectDefinition {
  name: string;
  phase: 'pre' | 'wrap' | 'post';
  description?: string;
}

// ── Contract Definition ──────────────────────────────────────

export interface ContractDefinition {
  name: string;
  extends?: string;
  fields: ContractField[];
}

export interface ContractField {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'array' | 'object' | 'ref' | 'any';
  required: boolean;
  values?: string[];
  of?: string;
}

// ── Parsed Blueprint (from YAML) ────────────────────────────

export interface ParsedBlueprint {
  /** Engine-loadable data — feeds directly into engine.load() */
  engine: BlueprintDefinition;

  /** App metadata */
  app: { name: string; description: string };

  /** Which grammar this blueprint uses */
  grammarId: string;

  /** Full piece definitions with all properties */
  pieces: AppPiece[];

  /** Flow definitions with connections and config */
  flows: AppFlow[];

  /** Effect configurations */
  effects: AppEffect[];

  /** Paths to module files (if declared) */
  modulePaths: string[];
}

// ── Parsed Module (from YAML) ───────────────────────────────

export interface ParsedModule {
  /** Engine-loadable nodes and edges */
  engine: {
    nodes: NodeDefinition[];
    edges: EdgeDefinition[];
  };

  /** Full piece definitions */
  pieces: AppPiece[];

  /** Flow definitions */
  flows: AppFlow[];
}

// ── Blueprint Validation ────────────────────────────────────

export interface ParserValidationError {
  message: string;
  pieceId?: string;
  flowName?: string;
}

export interface ParserValidationResult {
  valid: boolean;
  errors: ParserValidationError[];
}
