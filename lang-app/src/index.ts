// Public API

// ── Module ──
export { AppGrammar, createLanguage } from './module.js';

// ── Boot convenience ──
export { createAppGrammarEntry } from './boot-entry.js';
export type { AppGrammarEntryConfig, AppGrammarEntry } from './boot-entry.js';
export type { GrammarData } from './module.js';
export { StateManager, MemoryDataStore } from './state.js';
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
  StateManager as StateManagerInterface,
  HandlerRegistry as HandlerRegistryInterface,
  EffectRunnerInterface,
} from './types.js';