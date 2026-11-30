// ============================================================
// @vict/grammar — Public API
// ============================================================
//
// Types, Shapes, Structure, and Parsing for the Vict framework.
// Language modules import from here. Runtime imports from here.
// The engine stays independent.

// ── Types ───────────────────────────────────────────────────

export type {
  GrammarTypeDefinition,
  GrammarPropertyDefinition,
  GrammarEffectDefinition,
  ParsedGrammar,
  Piece,
  Connection,
  Flow,
  Effect,
  ParsedBlueprint,
  ParsedModule,
  ContractDefinition,
  ContractField,
  FieldType,
  BehaviorDefinition,
  GuideDefinition,
  GuideProcedure,
  LanguageModule,
  ParserValidationError,
  ParserValidationResult,
  ParsedApp,
  GrammarManifestEntry,
  BlueprintManifestEntry,
  CrossConnection,
  CrossFlow,
  CrossFlowConnection,
  LanguageFactoryConfig,
  LanguageFactoryResult,
  LanguageFactory,
  BootData,
  TypeInventory,
} from './types.js';

// ── Validation ──────────────────────────────────────────────

export { isConnectionValid, validateEdge } from './validation/types.js';
export { validateGraph } from './validation/graph.js';
export type { GraphValidationOptions } from './validation/graph.js';

// ── Structure ───────────────────────────────────────────────

export {
  validatePieceStructure,
  validateDuplicateIds,
  validateConnectionReferences,
  validateComposition,
  validateStructure,
} from './structure/piece.js';

// ── Parsing ─────────────────────────────────────────────────

export { parseGrammar } from './parsing/grammar-parser.js';
export { parseBlueprint, parseModule, mergeModules } from './parsing/blueprint-parser.js';
export { parseAppYaml } from './parsing/app-parser.js';

// ── Boot ────────────────────────────────────────────────────

export type { ParsedBlueprintData } from './boot/boot-data.js';
export { mergeTypeInventories } from './boot/type-merger.js';
export type { MergeResult } from './boot/type-merger.js';
