// Public API

// Boot functions
export { boot } from './boot.js';
export { bootMulti } from './multi-boot.js';

// HTTP
export { serve } from './http.js';

// App instance factory
export { createAppInstance, toServable, toMultiServable } from './app-instance.js';

// Combined dispatchers
export { CombinedValidator } from './combined-validator.js';
export { CombinedProcessor } from './combined-processor.js';
export { CombinedEditor } from './combined-editor.js';

// Parser (from @vict/grammar)
export { parseAppYaml } from '@vict/grammar';

// Playbook loader
export { loadPlaybooks } from './playbook-loader.js';
export type { PlaybookStore } from './playbook-loader.js';

// Language store
export { LanguageStore } from './language-store.js';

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

export type { ParsedApp, CrossConnection } from '@vict/grammar';