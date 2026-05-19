// Public API

// ── Grammar ──
export { AppGrammar } from './grammar.js';
export type { GrammarData } from './grammar.js';
export { DataLayer, MemoryDataStore } from './data-layer.js';
export { HandlerRegistry } from './handler-registry.js';
export { EffectRunner } from './effects.js';
export { isConnectionValid, validateEdge, validateGraph } from './validators.js';
export { resolvePieceParams, resolveValue } from './params.js';

// ── Boot Factory ──
export { createAppFlowEntry } from './boot-factory.js';
export type { AppFlowEntryConfig, AppFlowEntry } from './boot-factory.js';

// ── Parser (grammar owns its YAML format) ──
export { parseGrammar, parseBlueprint, parseModule, mergeModules } from './parser.js';
export {
  validatePieceStructure,
  validateDuplicateIds,
  validateConnectionReferences,
  validateComposition,
  validateStructure,
} from './blueprint-validators.js';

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
  EffectRunner as EffectRunnerInterface,
  ParsedGrammar,
  GrammarTypeDefinition,
  GrammarPropertyDefinition,
  GrammarEffectDefinition,
  ParsedBlueprint,
  ParsedModule,
  ParserValidationError,
  ParserValidationResult,
} from './types.js';
export { parseWriteIntent } from './types.js';
