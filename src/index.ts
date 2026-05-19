// Public API

export { boot } from './runtime.js';
export { bootMulti } from './multi-runtime.js';
export { CombinedGrammar } from './combined-grammar.js';
export { parseAppYaml } from './app-parser.js';

// Use GrammarEntry from multi-runtime (the functional one with grammar + parsedBlueprint)
export type { GrammarEntry as MultiGrammarEntry } from './multi-runtime.js';

export type {
  BootConfig,
  AppInstance,
  ParsedBlueprintData,
  MultiBootConfig,
  MultiAppInstance,
} from './types.js';

export type {
  ParsedApp,
  GrammarEntry as ParsedGrammarEntry,
  BlueprintEntry,
  CrossConnection,
} from './app-parser.js';