// ============================================================
// TYPES — Shared vocabulary for @vict/grammar
// ============================================================
//
// Types, Shapes, Structure, and Parsing — everything the
// grammar package owns. Language modules import these.
// The engine stays dumb — no types from here leak into engine.

import type { EngineNode, EngineEdge, BlueprintDefinition, SideEffectsLevel } from '@vict/engine';

// ── Grammar Types (the alphabet) ────────────────────────────

export interface GrammarTypeDefinition {
  name: string;
  description: string;
  connectsTo: string[];
  properties: GrammarPropertyDefinition[];
  processor?: string;
  outputFormat?: string;
  /** Side-effects level when tested in isolation */
  sideEffects?: SideEffectsLevel;
}

export interface GrammarPropertyDefinition {
  name: string;
  description?: string;
  values?: string[];
  type?: string;            // 'composition' | 'map' | undefined (scalar)
}

export interface GrammarEffectDefinition {
  name: string;
  phase: 'pre' | 'wrap' | 'post';
  description?: string;
}

// ── Parsed Grammar (from grammar.yaml) ──────────────────────

export interface ParsedGrammar {
  id: string;
  types: GrammarTypeDefinition[];
  effectTypes: GrammarEffectDefinition[];
  validConnections: [string, string][];
  contracts?: ContractDefinition[];
  behaviors?: BehaviorDefinition[];
  guide?: GuideDefinition;
}

// ── Behavior (built-in behaviors) ──────────────────────────

export interface BehaviorDefinition {
  name: string;
  description: string;
  body?: string;
  fields?: BehaviorFieldDefinition[];
}

export interface BehaviorFieldDefinition {
  name: string;
  type: string;
  required: boolean;
  description: string;
}

// ── Guide (procedures + rules for agents) ──────────────────

export interface GuideDefinition {
  procedures?: Record<string, GuideProcedure>;
  rules?: string[];
  /** Edge property documentation (error, on, carries) */
  'edge-properties'?: Record<string, EdgePropertyDefinition>;
}

export interface EdgePropertyDefinition {
  type: string;
  values?: string[];
  description: string;
  example?: Record<string, any>;
}

export interface GuideProcedure {
  steps: string[];
  pitfalls?: string[];
}

// ── Piece (the universal node declaration) ───────────────────

export interface Piece {
  id: string;
  type: string;
  does: string;
  properties: Record<string, any>;
  contains?: string[];
  bin?: string;
  /** Optional input contract name */
  input?: string;
  /** Optional output contract name */
  output?: string;
}

// ── Connection ──────────────────────────────────────────────

export interface Connection {
  from: string;
  to: string;
  carries?: string;
  on?: string;
  error?: boolean;
}

// ── Flow ────────────────────────────────────────────────────

export interface Flow {
  name: string;
  does: string;
  connections: Connection[];
  config?: Record<string, Record<string, any>>;
}

// ── Effect ──────────────────────────────────────────────────

export interface Effect {
  on: string;
  type: string;
  handler: string;
  rule: string;
}

// ── Parsed Blueprint (from blueprint.yaml) ──────────────────

export interface ParsedBlueprint {
  /** Engine-loadable data — feeds directly into engine.load() */
  engine: BlueprintDefinition;

  /** App metadata */
  app: { name: string; description: string };

  /** Which grammar this blueprint uses */
  grammarId: string;

  /** Full piece definitions with all properties */
  pieces: Piece[];

  /** Flow definitions with connections and config */
  flows: Flow[];

  /** Effect configurations */
  effects: Effect[];

  /** Paths to module files (if declared) */
  modulePaths: string[];
}

// ── Parsed Module ───────────────────────────────────────────

export interface ParsedModule {
  /** Engine-loadable nodes and edges */
  engine: {
    nodes: import('@vict/engine').NodeDefinition[];
    edges: import('@vict/engine').EdgeDefinition[];
  };

  /** Full piece definitions */
  pieces: Piece[];

  /** Flow definitions */
  flows: Flow[];
}

// ── Contract (future: v4-B contracts) ───────────────────────

export interface ContractDefinition {
  name: string;
  fields: ContractField[];
}

export type FieldType = 'string' | 'number' | 'boolean' | 'array' | 'object' | 'ref' | 'any';

export interface ContractField {
  name: string;
  type: FieldType;
  required: boolean;
  values?: string[];
  of?: string;
  description?: string;
}

// ── LanguageModule ──────────────────────────────────────────
//
// The contract between language modules and the runtime/engine.
// Every language module (lang-app, lang-ai, lang-space) implements this.

export interface LanguageModule {
  /** Unique identifier for this language */
  id: string;

  /** Parsed grammar data (types, connections, effects) */
  grammar: ParsedGrammar;

  /** Process a node when data arrives */
  processNode(node: EngineNode, payload: any, ctx: any): Promise<import('@vict/engine').ProcessResult>;

  /** Handle an error during processing */
  processError(node: EngineNode, error: any): Promise<import('@vict/engine').ErrorResult>;
}

// ── Validation Types ────────────────────────────────────────

export interface ParserValidationError {
  message: string;
  pieceId?: string;
  flowName?: string;
}

export interface ParserValidationResult {
  valid: boolean;
  errors: ParserValidationError[];
}

// ── App Manifest (from app.yaml) ────────────────────────────

export interface ParsedApp {
  app: {
    name: string;
    description: string;
  };
  grammars: GrammarManifestEntry[];
  blueprints: BlueprintManifestEntry[];
  crossConnections: CrossConnection[];
  crossFlows: CrossFlow[];
}

export interface GrammarManifestEntry {
  id: string;
  file: string;
  /** npm package override for language module discovery (default: @vict/lang-{id}) */
  package?: string;
  /** Per-language config (handler dirs, etc.) */
  config?: Record<string, any>;
}

export interface BlueprintManifestEntry {
  grammar: string;
  file: string;
}

export interface CrossConnection {
  from: string;   // "grammarId.type"
  to: string;     // "grammarId.type"
}

/** An actual cross-language edge (not just an allowed connection) */
export interface CrossFlow {
  /** Flow/scope name for this cross-language edge */
  name: string;
  /** Cross-language edges */
  connections: CrossFlowConnection[];
}

export interface CrossFlowConnection {
  from: string;       // piece ID
  to: string;         // piece ID
  carries?: string;
  on?: string;
  error?: boolean;
}

// ── Boot Data ───────────────────────────────────────────────
//
// What gets passed to language modules during boot.

export interface BootData {
  pieces?: any[];
  flows?: any[];
  effects?: any[];
}

// ── Type Inventory ──────────────────────────────────────────
//
// Merged type registry for multi-language apps.

export interface TypeInventory {
  /** Map of type name → owning language ID */
  ownership: Map<string, string>;
  /** All valid connections merged from all languages */
  validConnections: [string, string][];
  /** Cross-language connections */
  crossConnections: CrossConnection[];
}

// ── Language Factory ─────────────────────────────────────────
//
// Standard interface for language modules. Every language package
// should export a createLanguage() function matching this signature.
// The runtime CLI discovers and calls it — no hardcoded names.

export interface LanguageFactoryConfig {
  /** The parsed grammar.yaml data */
  parsedGrammar: ParsedGrammar;

  /** The parsed blueprint data for this language */
  parsedBlueprint: import('@vict/engine').ParsedBlueprintData;

  /** The app directory (for handler discovery, etc.) */
  appDir: string;

  /** The directory where the blueprint file lives */
  blueprintDir: string;

  /** The directory where the grammar.yaml lives */
  grammarDir: string;

  /** Optional config overrides from app.yaml languages[].config */
  config?: Record<string, any>;

  /** Whether to boot in offline/graceful-degradation mode */
  offline?: boolean;
}

export interface LanguageFactoryResult {
  /** The constructed GrammarDefinition */
  grammar: import('@vict/engine').GrammarDefinition;

  /** The parsed blueprint (may be modified from input) */
  parsedBlueprint: import('@vict/engine').ParsedBlueprintData;
}

export type LanguageFactory = (config: LanguageFactoryConfig) => Promise<LanguageFactoryResult>;
