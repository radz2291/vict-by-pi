// ============================================================
// TYPES — The runtime's vocabulary
// ============================================================
//
// Merged types from:
// - @vict/runtime (boot config, app instances, execution, inspection)
// - @vict/runtime (Servable, GatewayOptions, GatewayInstance)
//
// Plus new v4-B types for live editing, testing, tracing.

import type {
  GraphEngine,
  RuntimeEvent,
  LoggedEvent,
  GrammarSchema,
  LoadResult,
  BlueprintDefinition,
  GrammarDefinition,
  ParsedBlueprintData,
  EditBatch,
  EditBatchResult,
  TestResult,
  ValidationResult,
  EngineNode,
  EngineEdge,
} from '@vict/engine';

// ── Execution Result ────────────────────────────────────────

export interface ExecutionResult {
  /** Whether the flow completed without errors */
  success: boolean;

  /** Whether the flow was suspended at a gate */
  suspended: boolean;

  /** The gate node ID where the flow was suspended (only when suspended=true) */
  suspendedAt?: string;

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

  /** Detailed type definitions from parsed grammar.yaml (optional) */
  typeDetails?: any[];

  /** Effect definitions from parsed grammar.yaml (optional) */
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

  /** Currently suspended gate IDs */
  suspendedGates?: string[];
}

// ── Trace Result ────────────────────────────────────────────

export interface TraceResult {
  /** Starting piece ID */
  pieceId: string;

  /** Nodes reachable from this piece */
  nodes: { id: string; type: string; properties: Record<string, any>; contracts?: { input?: string; output?: string } }[];

  /** Edges from this piece */
  edges: { id: string; from: string; to: string; carries?: string; error?: boolean }[];

  /** Error if trace failed */
  error?: string;
}

// Re-export ParsedBlueprintData from engine (canonical location)
export type { ParsedBlueprintData } from '@vict/engine';

// ── Boot Configuration (legacy) ─────────────────────────────

export interface BootConfig {
  /** Pre-built grammar instance */
  grammar: GrammarDefinition;

  /** Pre-parsed blueprint data */
  parsedBlueprint: ParsedBlueprintData;

  /** Optional YAML parser for check() support */
  checkParser?: (yaml: string) => ParsedBlueprintData;

  /** Path to blueprint file for edit persistence */
  blueprintPath?: string;
}

// ── App Instance ────────────────────────────────────────────

export interface AppInstance {
  /** The running engine */
  engine: GraphEngine;

  /** The grammar instance */
  grammar: GrammarDefinition;

  /** Inject data at a node */
  inject(nodeId: string, payload: any): Promise<void>;

  /** Read data from a store */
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

  // ── Live Editing (v4-B) ──────────────────────────────────

  /** Incremental graph changes */
  edit(batch: EditBatch): EditBatchResult;

  /** Test one piece in isolation */
  test(pieceId: string, payload: any): Promise<TestResult>;

  /** Get the live graph as YAML */
  getGraph(): string;

  /** Resume a suspended gate by ID. Returns events from the continuation. */
  resumeGate(gateId: string, payload: any, condition?: string): Promise<import('@vict/engine').ResumeResult>;

  /** Reset the graph to empty */
  resetGraph(): { removedNodes: number; removedEdges: number };

  /** Get layout screens (undefined if no layout language loaded) */
  getLayout?(): ScreenData[] | undefined;
}

// ── Multi-Grammar Boot Configuration ───────────────────────

export interface MultiBootConfig {
  /** Raw app.yaml string */
  appYaml: string;

  /** Grammar ID → GrammarEntry */
  grammars: Record<string, import('./multi-boot.js').GrammarEntry>;

  /** Optional YAML parser for check() support */
  checkParser?: (yaml: string) => ParsedBlueprintData;
}

// ── Multi-Grammar App Instance ──────────────────────────────

export interface MultiAppInstance {
  /** The running engine */
  engine: GraphEngine;

  /** The combined grammar dispatcher */
  grammar: GrammarDefinition;

  /** Boot errors by grammar ID */
  bootErrors?: Map<string, string>;

  /** Sub-grammar definitions (for advanced inspection) */
  grammarDefs?: Map<string, GrammarDefinition>;

  /** Inject data at a node */
  inject(nodeId: string, payload: any): Promise<void>;

  /** Read data from a grammar's store */
  read(grammarId: string, storeId: string): any[];

  /** Listen to engine events */
  onEvent(listener: (event: RuntimeEvent) => void): () => void;

  /** Listen to grammar events from any sub-grammar */
  onGrammarEvent(listener: (event: any) => void): () => void;

  // ── Agent Queryability ────────────────────────────────────

  /** Describe the combined grammar */
  describe(): GrammarSchema;

  /** Get the recorded engine event log */
  getEngineLog(): LoggedEvent[];

  /** Clear event logs */
  clearLogs(): void;

  /** Inject data and return structured execution result */
  execute(nodeId: string, payload: any): Promise<ExecutionResult>;

  /** Full runtime state in one call */
  inspect(): InspectionResult;

  // ── Live Editing (feature parity with AppInstance) ──────

  /** Incremental graph changes */
  edit(batch: EditBatch): EditBatchResult;

  /** Test one piece in isolation */
  test(pieceId: string, payload: any): Promise<TestResult>;

  /** Get the live graph as YAML */
  getGraph(): string;

  /** Resume a suspended gate by ID */
  resumeGate(gateId: string, payload: any, condition?: string): Promise<import('@vict/engine').ResumeResult>;

  /** Validate a proposed blueprint YAML without modifying the running app */
  check?(blueprintYaml: string): LoadResult;

  /** Trace graph from a piece */
  trace(pieceId: string): TraceResult;

  /** Reset the graph to empty */
  resetGraph(): { removedNodes: number; removedEdges: number };

  /** Get layout screens (undefined if no layout language loaded) */
  getLayout?(): ScreenData[] | undefined;
}

// ── Servable (absorbed from gateway) ────────────────────────

export interface Servable {
  /** The running engine */
  engine: GraphEngine;

  /** Inject data and return structured execution result */
  execute(nodeId: string, payload: any): Promise<ExecutionResult>;

  /** Full runtime state in one call */
  inspect(): InspectionResult;

  /** Validate a proposed blueprint without loading (optional) */
  check?(blueprintYaml: string): LoadResult;

  // ── Live Editing (v4-B) ──────────────────────────────────

  /** Incremental graph changes */
  edit?(batch: EditBatch): EditBatchResult;

  /** Test one piece in isolation */
  test?(pieceId: string, payload: any): Promise<TestResult>;

  /** Get the live graph as YAML */
  getGraph?(): string;

  /** Trace graph from a piece */
  trace?(pieceId: string): TraceResult;

  /** Resume a suspended gate */
  resumeGate?(gateId: string, payload: any, condition?: string): Promise<import('@vict/engine').ResumeResult>;

  // ── Playbooks ────────────────────────────────────────────

  /** Playbook catalog (name + tags + when for each entry) */
  playbooks?(): PlaybookCatalogEntry[];

  /** Full playbook entry by name */
  playbook?(name: string): PlaybookEntry | null;

  // ── Language Surface ──────────────────────────────────────

  /** List all loaded languages with summary */
  languages?(): LanguageSummary[];

  /** Full detail of one language by ID */
  language?(id: string): LanguageDetail | null;

  /** Validate a proposed grammar.yaml */
  languageValidate?(yaml: string): LanguageValidateResult;

  /** Reset the graph to empty (remove all nodes and edges) */
  resetGraph?(): { removedNodes: number; removedEdges: number };

  // ── Layout ──────────────────────────────────────────────

  /** Get parsed layout screens (undefined if no layout language loaded) */
  getLayout?(): ScreenData[] | undefined;
}

// ── Layout Data (returned by GET /layout) ────────────────────

export interface ScreenData {
  id: string;
  does: string;
  root: any;
  overlays?: any[];
}

// ── HTTP Server Options ─────────────────────────────────────

export interface HttpOptions {
  /** Port to listen on (default: 0 = random available port) */
  port?: number;
  /** Host to bind to (default: 'localhost') */
  host?: string;
}

export interface HttpInstance {
  /** The running HTTP server */
  server: import('node:http').Server;
  /** The URL the server is listening on */
  url: string;
  /** Shut down the server */
  close(): void;
}

// ── Language Surface Types ────────────────────────────────

export interface LanguageSummary {
  id: string;
  typeCount: number;
  types: string[];
  contractCount: number;
  behaviorCount: number;
  effectCount: number;
  /** Boot status: 'ready' | 'degraded' | 'fallback' */
  status?: string;
  /** Boot error message if status is degraded/fallback */
  bootError?: string;
}

export interface LanguageDetail {
  id: string;
  types: Array<{
    name: string;
    description: string;
    connectsTo: string[];
    properties: Array<{ name: string; description?: string; values?: string[]; type?: string }>;
    processor?: string;
    outputFormat?: string;
    requirements?: string[];
  }>;
  validConnections: [string, string][];
  contracts?: Array<{
    name: string;
    fields: Array<{ name: string; type: string; required: boolean; values?: string[]; of?: string }>;
  }>;
  behaviors?: Array<{
    name: string;
    description: string;
    body?: string;
    fields?: Array<{ name: string; type: string; required: boolean; description: string }>;
  }>;
  guide?: import('@vict/engine').GuideDefinition;
  /** Cross-language connections involving this language's types */
  crossConnections?: Array<{ from: string; to: string }>;
  /** True if this language is using a fallback pass-through processor */
  fallback?: boolean;
  /** Boot status: 'ready' | 'degraded' | 'fallback' */
  status?: string;
  /** Boot error message if status is degraded/fallback */
  bootError?: string;
}

export interface LanguageValidateResult {
  valid: boolean;
  types: string[];
  errors: Array<{ message: string }>;
  warnings: Array<{ type?: string; message: string; existingLanguage?: string }>;
}

// ── Playbook Types (runtime layer) ─────────────────────────────────

export interface PlaybookCatalogEntry {
  name: string;
  tags: string[];
  when: string;
}

export interface PlaybookEntry {
  name: string;
  tags: string[];
  when: string;
  reasoning: string;
  graph: PlaybookGraph;
  choices: string[];
  variants: PlaybookVariant[];
}

export interface PlaybookGraph {
  pieces: PlaybookPiece[];
  wires: PlaybookWire[];
}

export interface PlaybookPiece {
  id: string;
  type: string;
  does: string;
  [key: string]: any;
}

export interface PlaybookWire {
  from: string;
  to: string;
  [key: string]: any;
}

export interface PlaybookVariant {
  name: string;
  when: string;
  changes: PlaybookVariantChange[];
}

export interface PlaybookVariantChange {
  remove?: { piece?: string; wire?: { from: string; to: string } };
  add?: {
    pieces?: PlaybookPiece[];
    wires?: PlaybookWire[];
  };
}
