// ============================================================
// TYPES — The runtime's vocabulary
// ============================================================

import type { GraphEngine, RuntimeEvent } from '@ara/engine';
import type { AppGrammar, DataLayer, HandlerRegistry, GrammarEvent } from '@ara/grammar';

// ── Boot Configuration ──────────────────────────────────────

export interface BootConfig {
  /** Raw blueprint YAML string */
  blueprintYaml: string;

  /** Raw grammar YAML string (required — no default) */
  grammarYaml: string;

  /** Function handlers, keyed by handler name */
  handlers?: Record<string, FunctionHandler>;

  /** Effect handlers, keyed by effect handler name */
  effectHandlers?: Record<string, EffectHandler>;

  /** External handlers, keyed by external handler name */
  externals?: Record<string, ExternalHandler>;
}

// ── App Instance ────────────────────────────────────────────

export interface AppInstance {
  /** The running engine */
  engine: GraphEngine;

  /** The grammar instance */
  grammar: AppGrammar;

  /** The data layer — read/write stores */
  dataLayer: DataLayer;

  /** The handler registry */
  registry: HandlerRegistry;

  /** Fire an input by piece ID */
  inject(pieceId: string, payload: any): Promise<void>;

  /** Read data from a store */
  read(storeId: string): any[];

  /** Listen to engine events (node-processed, node-error, flow-done) */
  onEvent(listener: (event: RuntimeEvent) => void): () => void;

  /** Listen to grammar events (navigation, data-written, loading, etc.) */
  onGrammarEvent(listener: (event: GrammarEvent) => void): () => void;

  /** Set the active execution flow */
  setFlow(flowName: string): void;
}

// ── Handler Types ───────────────────────────────────────────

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
