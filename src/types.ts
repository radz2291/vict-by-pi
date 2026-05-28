// ============================================================
// TYPES — @vict/agent vocabulary
// ============================================================

import type { LoggedEvent } from '@vict/engine';
import type {
  GrammarTypeDefinition,
  ContractDefinition,
  BehaviorDefinition,
  GuideDefinition,
} from '@vict/grammar';

// ── Briefing ────────────────────────────────────────────────

export interface Briefing {
  /** Merged type definitions from all grammars */
  types: Record<string, GrammarTypeDefinition>;

  /** Merged contract definitions from all grammars */
  contracts: Record<string, ContractDefinition>;

  /** Merged behavior definitions from all grammars */
  behaviors: Record<string, BehaviorDefinition>;

  /** Merged connection rules from all grammars + cross-connections */
  connections: ConnectionRule[];

  /** Merged guide sections from all grammars */
  guide: GuideDefinition;

  /** Live pieces from running engine (empty if not running) */
  pieces: any[];

  /** Live store contents from running engine (empty if not running) */
  stores: Record<string, any[]>;

  /** Live events from running engine (empty if not running) */
  events: LoggedEvent[];
}

export interface ConnectionRule {
  from: string;
  to: string;
  crossGrammar?: boolean;
}

export interface LiveState {
  pieces: any[];
  stores: Record<string, any[]>;
  events: LoggedEvent[];
}

// ── Trace ───────────────────────────────────────────────────

export interface TraceResult {
  piece?: {
    id: string;
    type: string;
    properties: Record<string, any>;
  };
  receivesFrom: TraceWire[];
  flowsTo: TraceWire[];
  contains: string[];
  containedBy: string | null;
  storeState: any[] | null;
  error?: string;
}

export interface TraceWire {
  edge: string;
  source: string;
  target?: string;
  scope: string | null;
  condition: string | null;
  error: boolean;
}

// ── Operator Types ───────────────────────────────────────────
//
// Types for the Operator HTTP client. These represent the
// shapes an agent sends and receives over the wire.
// Independent of engine internals — pure wire contract.

/** Definition for adding a new piece via operator */
export interface PieceDef {
  id: string;
  type: string;
  does: string;
  input?: string;
  output?: string;
  handler?: string;
  behavior?: { type: string; fields: Record<string, any> };
  properties?: Record<string, any>;
}

/** Definition for adding a new wire via operator */
export interface WireDef {
  from: string;
  to: string;
  carries: string;
  flow?: string;
  error?: boolean;
  condition?: string;
  /** Event-type filter for entry points (realtime, auth-hook). Maps to edge.properties.on. */
  on?: string;
}

/** Batch edit for raw /edit access */
export interface OperatorEditBatch {
  addPieces?: PieceDef[];
  addWires?: WireDef[];
  removePieces?: string[];
  removeWires?: { from: string; to: string }[];
}

/** Structured error from edit operations */
export interface OperatorError {
  message: string;
  piece?: string;
  wire?: string;
}

/** Result from any edit operation */
export interface OperatorEditResult {
  applied: boolean;
  changes: { added: string[]; removed: string[] };
  errors: OperatorError[];
  warnings: OperatorError[];
  state: { storesPreserved: boolean; gatesPreserved: boolean; joinsPreserved: boolean };
}

/** Result from testing a piece in isolation */
export interface OperatorTestResult {
  pieceId: string;
  output: any;
  targets: Array<{ edgeId: string; condition: string | null; payload: any }>;
  contract: { declared: string; valid: boolean; errors?: string[] };
  sideEffects: 'none' | 'internal-only' | 'full';
  duration: number;
  error?: string;
}

/** Result from executing a full flow */
export interface OperatorExecutionResult {
  success: boolean;
  suspended: boolean;
  suspendedAt?: string;
  events: Array<{ t: number; event: any }>;
  grammarEvents: any[];
  errors: string[];
  duration: number;
}

/** Result from tracing a piece */
export interface OperatorTraceResult {
  pieceId: string;
  nodes: Array<{ id: string; type: string; properties: Record<string, any>; contracts?: { input?: string; output?: string } }>;
  edges: Array<{ id: string; from: string; to: string; carries?: string; error?: boolean; on?: string | null }>;
  error?: string;
}

/** Full app state from /state */
export interface OperatorAppState {
  grammar: any;
  pieces: Array<{ id: string; type: string; does: string; [key: string]: any }>;
  flows: Array<{ name: string; does: string; connectionCount: number }>;
  dataStores: Record<string, any[]>;
  eventLog: any[];
  errors: string[];
  suspendedGates?: string[];
}

/** Result from checking a blueprint */
export interface OperatorCheckResult {
  success: boolean;
  errors: Array<{ message: string; nodeId?: string; edgeId?: string }>;
  nodeCount: number;
  edgeCount: number;
}

/** Result from resuming a gate */
export interface OperatorResumeResult {
  resumed: boolean;
  gateId: string;
  branch?: string;
  events: any[];
  error?: string;
}

// ── Playbook Types ───────────────────────────────────────────

/** Lightweight catalog entry — served by GET /playbooks */
export interface PlaybookCatalogEntry {
  name: string;
  tags: string[];
  when: string;
}

/** Full playbook entry — served by GET /playbooks/:name */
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
  input?: string;
  output?: string;
  handler?: string;
  behavior?: { type: string; fields: Record<string, any> };
  properties?: Record<string, any>;
  /** Source-specific */
  kind?: string;
  field?: string;
  /** Fan-specific */
  over?: string;
  as?: string;
}

export interface PlaybookWire {
  from: string;
  to: string;
  carries?: string;
  flow?: string;
  error?: boolean;
  condition?: string;
  /** Event-type filter for entry points (realtime, auth-hook). Maps to edge.properties.on. */
  on?: string;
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

/** Catalog response from GET /playbooks */
export type PlaybookCatalog = PlaybookCatalogEntry[];

/** A resolved plan ready for building — ${variables} filled in */
export interface GraphPlan {
  task: string;
  sourcePlaybook: string;
  pieces: PieceDef[];
  wires: WireDef[];
  choices: Record<string, string>;
  questions: string[];
  assumptions: string[];
}

/** Result from buildPlan() */
export interface BuildPlanResult {
  pieces: Array<{ id: string; success: boolean; error?: string }>;
  wires: Array<{ from: string; to: string; success: boolean; error?: string }>;
  allApplied: boolean;
  warnings?: string[];
  errors?: string[]; // Fatal errors that prevented application
}

// ── Healer / Diagnosis Types ────────────────────────────────

export type SymptomType =
  | 'handler-error'
  | 'contract-mismatch'
  | 'missing-error-wire'
  | 'store-full'
  | 'dead-letter'
  | 'gate-stuck'
  | 'join-timeout'
  | 'degraded-language';

export interface Symptom {
  type: SymptomType;
  pieceId: string;
  detail: string;
  evidence: any;
}

export interface Diagnosis {
  pieceId: string;
  symptoms: Symptom[];
  rootCause: string;
  fix: ProposedFix;
  confidence: 'high' | 'medium' | 'low';
}

export interface ProposedFix {
  description: string;
  actions: FixAction[];
  risk: 'safe' | 'moderate' | 'destructive';
}

export type FixActionType =
  | 'replace-handler'
  | 'add-behavior'
  | 'add-wire'
  | 'remove-wire'
  | 'replace-piece'
  | 'clear-store'
  | 'resume-gate';

export interface FixAction {
  type: FixActionType;
  pieceId: string;
  detail: any;
}

export interface HealResult {
  applied: boolean;
  verified: boolean;
  diagnosis: Diagnosis;
  actions: Array<{ action: FixAction; success: boolean; error?: string }>;
  postFixTest?: any;
}

// ── Language Surface Types ───────────────────────────────────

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
  guide?: any;
  /** Boot status: 'ready' | 'degraded' | 'fallback' */
  status?: string;
  /** Boot error message if status is degraded/fallback */
  bootError?: string;
  /** True if this language is using a fallback pass-through processor */
  fallback?: boolean;
}

export interface LanguageValidateResult {
  valid: boolean;
  types: string[];
  errors: Array<{ message: string }>;
  warnings: Array<{ type?: string; message: string; existingLanguage?: string }>;
}
