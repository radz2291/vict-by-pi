// Public API — everything consumers need from the engine

export { GraphEngine } from './engine.js';
export { ShapeChecker } from './shape-checker.js';
export type {
  EngineNode,
  EngineEdge,
  GrammarDefinition,
  ProcessResult,
  Target,
  ErrorResult,
  DeliveryMode,
  ValidationResult,
  ValidationError,
  BlueprintDefinition,
  ParsedBlueprintData,
  NodeDefinition,
  EdgeDefinition,
  RuntimeEvent,
  RuntimeEventListener,
  LoadResult,
  RunnableApp,
  GrammarBootData,
  BootableGrammar,
  GrammarSchema,
  LoggedEvent,
  ContractShape,
  FieldShape,
  ShapeValidationResult,
  ShapeError,
} from './types.js';
