// ============================================================
// TYPES — The runtime's vocabulary
// ============================================================

import type { GraphEngine, RuntimeEvent } from '@ara/engine';
import type {
  AppGrammar,
  DataLayer,
  HandlerRegistry,
  GrammarEvent,
  FunctionHandler,
  EffectHandler,
  ExternalHandler,
  HandlerContext,
  EffectResult,
} from '@ara/grammar';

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

// ── Multi-Grammar Boot Configuration ───────────────────────

export interface MultiBootConfig {
  /** Raw app.yaml string */
  appYaml: string;

  /** Grammar ID → raw grammar YAML string */
  grammarYamls: Record<string, string>;

  /** Grammar ID → raw blueprint YAML string (for app-flow format) */
  blueprintYamls?: Record<string, string>;

  /** Grammar ID → pre-parsed blueprint data (for grammars with their own parser) */
  parsedBlueprints?: Record<string, import('./multi-runtime.js').ParsedBlueprintData>;

  /** Grammar ID → custom GrammarDefinition instance (for grammars with their own processors) */
  grammarInstances?: Record<string, import('@ara/engine').GrammarDefinition>;

  /** Function handlers, keyed by handler name */
  handlers?: Record<string, FunctionHandler>;

  /** Effect handlers, keyed by effect handler name */
  effectHandlers?: Record<string, EffectHandler>;

  /** External handlers, keyed by external handler name */
  externals?: Record<string, ExternalHandler>;
}

// ── Multi-Grammar App Instance ──────────────────────────────

export interface MultiAppInstance {
  /** The single merged engine */
  engine: GraphEngine;

  /** The combined grammar dispatcher */
  grammar: import('@ara/engine').GrammarDefinition;

  /** Inject into the merged engine */
  inject(pieceId: string, payload: any): Promise<void>;

  /** Read from a specific grammar's data layer */
  read(grammarId: string, storeId: string): any[];

  /** Listen to engine events */
  onEvent(listener: (event: RuntimeEvent) => void): () => void;

  /** Listen to grammar events from a specific grammar */
  onGrammarEvent(grammarId: string, listener: (event: GrammarEvent) => void): () => void;
}

// ── Handler Types (re-exported from grammar — single source of truth) ──

export type {
  FunctionHandler,
  EffectHandler,
  ExternalHandler,
  HandlerContext,
  EffectResult,
} from '@ara/grammar';
