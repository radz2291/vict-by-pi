// Public API

// Boot functions
export { boot } from './boot.js';
export { bootMulti } from './multi-boot.js';

// HTTP
export { serve } from './http.js';

// App instance factory
export { createAppInstance, toServable } from './app-instance.js';

// Combined dispatchers
export { CombinedGrammar } from './combined-grammar.js';
export { CombinedValidator } from './combined-validator.js';
export { CombinedProcessor } from './combined-processor.js';
export { CombinedEditor } from './combined-editor.js';

// Parser
export { parseAppYaml } from './app-parser.js';

// Types
export type { GrammarEntry as MultiGrammarEntry } from './multi-boot.js';

export type {
  BootConfig,
  AppInstance,
  ParsedBlueprintData,
  MultiBootConfig,
  MultiAppInstance,
  ExecutionResult,
  InspectionResult,
  TraceResult,
  Servable,
  HttpOptions,
  HttpInstance,
} from './types.js';

export type {
  ParsedApp,
  GrammarEntry as ParsedGrammarEntry,
  BlueprintEntry,
  CrossConnection,
} from './app-parser.js';
