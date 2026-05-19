// ============================================================
// TYPES — The runtime's vocabulary
// ============================================================

import type { GraphEngine, RuntimeEvent, RunnableApp, LoggedEvent, GrammarSchema, LoadResult, BlueprintDefinition, GrammarDefinition } from '@vict/engine';

// ── Execution Result ────────────────────────────────────────

export interface ExecutionResult {
  /** Whether the flow completed without errors */
  success: boolean;

  /** All engine events that occurred during execution */
  events: LoggedEvent[];

  /** All grammar events that occurred during execution */
  grammarEvents: any[];

  /** Error messages from any node-error events */
  errors: string[];

  /** Wall-clock duration in milliseconds */
  duration: number;
}

// ── Inspection Result ────────────────────────────────────────

export interface InspectionResult {
  /** Grammar schema (from engine) */
  grammar: GrammarSchema;

  /** Detailed type definitions from parsed grammar.yaml (optional — only for YAML grammars) */
  typeDetails?: any[];

  /** Effect definitions from parsed grammar.yaml (optional — only for YAML grammars) */
  effects?: any[];

  /** All loaded pieces */
  pieces: { id: string; type: string; does: string; [key: string]: any }[];

  /** All flows */
  flows: { name: string; does: string; connectionCount: number }[];

  /** Current data store contents */
  dataStores: Record<string, any[]>;

  /** Recent engine events */
  eventLog: LoggedEvent[];

  /** Errors */
  errors: string[];
}

// ── Parsed Blueprint Data ───────────────────────────────────

/** Engine-ready data + grammar metadata — shared between boot() and bootMulti() */
export interface ParsedBlueprintData {
  /** Engine-loadable nodes and edges */
  engine: BlueprintDefinition;
  /** Grammar-specific pieces, flows, effects */
  pieces?: any[];
  flows?: any[];
  effects?: any[];
}

// ── Boot Configuration ──────────────────────────────────────

export interface BootConfig {
  /** Pre-built grammar instance */
  grammarInstance: GrammarDefinition;

  /** Pre-parsed blueprint data */
  parsedBlueprint: ParsedBlueprintData;

  /** Optional YAML parser for check() support. If not provided, check() throws. */
  checkParser?: (yaml: string) => ParsedBlueprintData;
}

// ── App Instance ────────────────────────────────────────────

export interface AppInstance {
  /** The running engine */
  engine: GraphEngine;

  /** The grammar instance */
  grammar: GrammarDefinition;

  /** Inject data at a node */
  inject(nodeId: string, payload: any): Promise<void>;

  /** Read data from a store (grammar-specific, may not exist on all grammars) */
  read(storeId: string): any[];

  /** Listen to engine events */
  onEvent(listener: (event: RuntimeEvent) => void): () => void;

  /** Listen to grammar events */
  onGrammarEvent(listener: (event: any) => void): () => void;

  /** Set the active execution flow */
  setFlow(flowName: string): void;

  // ── Agent Queryability ────────────────────────────────────

  /** Describe the registered grammar */
  describe(): GrammarSchema;

  /** Get the recorded engine event log */
  getEngineLog(): LoggedEvent[];

  /** Get grammar events buffer */
  getGrammarLog(): any[];

  /** Clear both engine and grammar event logs */
  clearLogs(): void;

  /** Validate a proposed blueprint YAML without modifying the running app */
  check(blueprintYaml: string): LoadResult;

  /** Inject data and return structured execution result */
  execute(nodeId: string, payload: any): Promise<ExecutionResult>;

  /** Full runtime state in one call */
  inspect(): InspectionResult;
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
  parsedBlueprints?: Record<string, ParsedBlueprintData>;

  /** Grammar ID → custom GrammarDefinition instance (for grammars with their own processors) */
  grammarInstances?: Record<string, import('@vict/engine').GrammarDefinition>;

  /** Function handlers, keyed by handler name */
  handlers?: Record<string, any>;

  /** Effect handlers, keyed by effect handler name */
  effectHandlers?: Record<string, any>;

  /** External handlers, keyed by external handler name */
  externals?: Record<string, any>;
}

// ── Multi-Grammar App Instance ──────────────────────────────

export interface MultiAppInstance extends RunnableApp {
  /** The combined grammar dispatcher */
  grammar: import('@vict/engine').GrammarDefinition;

  /** Listen to grammar events from a specific grammar */
  onGrammarEvent(grammarId: string, listener: (event: any) => void): () => void;

  // ── Agent Queryability ────────────────────────────────────

  /** Describe the combined grammar */
  describe(): GrammarSchema;

  /** Get the recorded engine event log */
  getEngineLog(): LoggedEvent[];

  /** Clear event logs */
  clearLogs(): void;

  /** Validate a proposed blueprint YAML without modifying the running app */
  check(blueprintYaml: string): LoadResult;

  /** Inject data and return structured execution result */
  execute(nodeId: string, payload: any): Promise<ExecutionResult>;

  /** Full runtime state in one call */
  inspect(): InspectionResult;
}


