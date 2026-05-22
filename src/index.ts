// Public API

// ── Grammar ──
export { AppGrammar } from './grammar.js';
export type { GrammarData } from './grammar.js';
export { DataLayer, MemoryDataStore } from './data-layer.js';
export { HandlerRegistry } from './handler-registry.js';
export { EffectRunner } from './effects.js';
export { resolvePieceParams, resolveValue } from './params.js';

// ── Types ──
export type {
  AppPiece,
  AppFlow,
  AppEffect,
  AppConnection,
  WriteIntent,
  FunctionHandler,
  EffectHandler,
  ExternalHandler,
  HandlerContext,
  EffectResult,
  IDataStore,
  DataStoreFactory,
  ProcessorContext,
  GrammarEvent,
  GrammarEventType,
  DataLayer as DataLayerInterface,
  HandlerRegistry as HandlerRegistryInterface,
  EffectRunnerInterface,
} from './types.js';