// ============================================================
// TYPES — The shared vocabulary of the engine
// ============================================================
//
// No opinions. No interpretation. Just shapes.
// The engine stores these. The grammar gives them meaning.

// ── Node ────────────────────────────────────────────────────
//
// The fundamental unit. It exists. It can be found.
// It holds properties the engine doesn't interpret.

export interface EngineNode {
  id: string;
  type: string;                         // defined by grammar, meaningless to engine
  properties: Record<string, any>;      // key/value pairs, defined by grammar
  children: string[];                   // child node IDs (composition)
  parent: string | null;                // parent node ID, null if root-level
}

// ── Edge ────────────────────────────────────────────────────
//
// A connection between two nodes. Something travels through it.

export interface EngineEdge {
  id: string;
  from: string;                         // source node ID
  to: string;                           // target node ID
  properties: Record<string, any>;      // key/value pairs, defined by grammar
  scope: string | null;                 // defined by grammar (e.g. flow name)
}

// ── Grammar ─────────────────────────────────────────────────
//
// The contract Layer 2 implements to plug into the engine.

export interface GrammarDefinition {
  id: string;
  types: string[];

  /** Valid type-to-type connection pairs */
  validConnections: [string, string][];

  /** Validate a proposed edge before it's created */
  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult;

  /** Validate the full graph after loading */
  validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult;

  /** Process a node when data arrives. Returns result + where to deliver next */
  processNode(node: EngineNode, payload: any): Promise<ProcessResult>;

  /** Handle an error during processing */
  processError(node: EngineNode, error: any): Promise<ErrorResult>;

  /** Optional: return rich grammar schema data for agent discovery */
  getSchemaData?(): GrammarSchema;
}

// ── Processing Results ──────────────────────────────────────

export type DeliveryMode = 'sequential' | 'parallel' | 'suspended' | 'collected';

export interface ProcessResult {
  result: any;
  targets: Target[];
  deliveryMode?: DeliveryMode;
  // Extensions for specific modes:
  gateId?: string;        // for suspended mode
  timeout?: number;       // for suspended mode (seconds)
  expectCount?: number;   // for collected mode
}

export interface Target {
  edgeId: string;
  payload: any;
}

export interface ErrorResult {
  action: 'stop' | 'retry' | 'skip';
  targets?: Target[];
}

// ── Validation ──────────────────────────────────────────────

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

export interface ValidationError {
  message: string;
  nodeId?: string;
  edgeId?: string;
}

// ── Blueprint ───────────────────────────────────────────────
//
// The declaration format the Loading System reads.

export interface BlueprintDefinition {
  grammar: string;
  nodes: NodeDefinition[];
  edges: EdgeDefinition[];
}

// Parsed blueprint data — the box grammars fill and the runtime passes around.
// Lived in @vict/runtime; moved here so grammars don't depend upward.

export interface ParsedBlueprintData {
  /** Engine-loadable nodes and edges */
  engine: BlueprintDefinition;
  /** Grammar-specific pieces, flows, effects */
  pieces?: any[];
  flows?: any[];
  effects?: any[];
}

export interface NodeDefinition {
  id: string;
  type: string;
  properties?: Record<string, any>;
  children?: string[];
}

export interface EdgeDefinition {
  id?: string;
  from: string;
  to: string;
  properties?: Record<string, any>;
  scope?: string;
}

// ── Runtime Events ──────────────────────────────────────────

export type RuntimeEventType =
  | 'node-processed'
  | 'node-error'
  | 'flow-done'
  | 'gate-suspended';

export interface RuntimeEvent {
  type: RuntimeEventType;
  nodeId: string;
  payload?: any;
  error?: any;
}

export type RuntimeEventListener = (event: RuntimeEvent) => void;

// ── Grammar Schema (Describe) ───────────────────────────────

/** What the engine knows about its registered grammar */
export interface GrammarSchema {
  /** Grammar identifier */
  id: string;

  /** All type names this grammar defines */
  types: string[];

  /** Valid type-to-type connection pairs */
  validConnections: [string, string][];

  /** Connection pairs with language context (multi-language apps only) */
  connectionDetails?: Array<{
    from: string;
    to: string;
    fromLanguage: string | null;
    toLanguage: string | null;
    crossLanguage: boolean;
  }>;

  /** Type definitions with descriptions and properties */
  typeDefinitions?: GrammarTypeDefinition[];

  /** Contract definitions */
  contracts?: ContractDefinition[];

  /** Behavior definitions */
  behaviors?: BehaviorDefinition[];

  /** Guide for agents (procedures + rules) */
  guide?: GuideDefinition;
}

/** Rich type definition from grammar.yaml */
export interface GrammarTypeDefinition {
  name: string;
  description: string;
  connectsTo: string[];
  properties: GrammarPropertyDefinition[];
  processor?: string;
  /** Describes the output format for this type (e.g., fan, join) */
  outputFormat?: string;
  /** Runtime dependencies this type requires (e.g., 'pi-sdk') */
  requirements?: string[];
  /** Owning language ID (set by combined grammar in multi-language apps) */
  language?: string;
  /** Side-effects level when tested in isolation */
  sideEffects?: SideEffectsLevel;
}

export interface GrammarPropertyDefinition {
  name: string;
  description?: string;
  values?: string[];
  type?: string;
}

export interface ContractDefinition {
  name: string;
  fields: ContractFieldDefinition[];
}

export interface ContractFieldDefinition {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'array' | 'object' | 'ref' | 'any';
  required: boolean;
  values?: string[];
  of?: string;
  description?: string;
}

export interface BehaviorDefinition {
  name: string;
  description: string;
  /** Behavior-specific note (e.g., how payload is forwarded) */
  body?: string;
  /** Field schemas for this behavior */
  fields?: BehaviorFieldDefinition[];
}

export interface BehaviorFieldDefinition {
  name: string;
  type: string;
  required: boolean;
  description: string;
}

export interface GuideDefinition {
  procedures?: Record<string, GuideProcedure>;
  rules?: string[];
  /** Edge property documentation (error, on, carries) */
  'edge-properties'?: Record<string, any>;
}

export interface GuideProcedure {
  steps: string[];
  pitfalls?: string[];
}

// ── Event Log (Recall) ─────────────────────────────────────

/** A recorded runtime event with timing information */
export interface LoggedEvent {
  /** Milliseconds since engine construction */
  t: number;

  /** The original runtime event */
  event: RuntimeEvent;
}

// ── Loading Result ──────────────────────────────────────────

export interface LoadResult {
  success: boolean;
  errors: ValidationError[];
  nodeCount: number;
  edgeCount: number;
}

// ── Runnable App ────────────────────────────────────────────
//
// Minimal interface for tools that drive an app (CLI runners,
// test harnesses, etc). Defined in the engine — the shared
// vocabulary layer — so grammars can depend on it without
// reaching up to the runtime.

export interface RunnableApp {
  /** The running engine */
  readonly engine: import('./engine.js').GraphEngine;

  /** Inject data at a node */
  inject(pieceId: string, payload: any): Promise<void>;

  /** Read from a grammar's data store */
  read(grammarId: string, storeId: string): any[];

  /** Listen to engine events */
  onEvent(listener: RuntimeEventListener): () => void;
}

// ── Contract Shapes ────────────────────────────────────────
//
// Named schemas of typed fields. Engine defines the shapes.
// Grammar fills them. Language modules check against them.

export interface ContractShape {
  fields: FieldShape[];
}

export interface FieldShape {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'array' | 'object' | 'ref' | 'any';
  required: boolean;
  of?: string;        // for array and ref types
  values?: string[];  // enum constraint
}

export interface ShapeValidationResult {
  valid: boolean;
  errors: ShapeError[];
}

export interface ShapeError {
  field: string;
  message: string;
}

// ── Grammar Boot Protocol ──────────────────────────────────
//
// Optional lifecycle hooks that grammars implement to receive
// blueprint data and engine references during multi-grammar
// boot. The runtime calls these uniformly — no instanceof
// checks or duck-typing needed.

export interface GrammarBootData {
  pieces?: any[];
  flows?: any[];
  effects?: any[];
}

export interface BootableGrammar extends GrammarDefinition {
  /** Pre-load: populate state needed for validation during engine.load() */
  preBoot?(data: GrammarBootData): void;

  /** Post-load: full initialization with engine edge access */
  boot?(data: GrammarBootData, getOutgoing: (nodeId: string) => EngineEdge[]): void;
}

// ── Live Editing ───────────────────────────────────────────
//
// The three plugs that higher layers fill to give the engine
// validation, processing, and editing behavior.
// GrammarDefinition remains the legacy combined interface;
// these separate plugs allow targeted wiring.

/** Plug 1: Validator — asked during loading and live edits */
export interface Validator {
  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult;
  validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult;
}

/** Plug 2: Processor — asked during execution */
export interface Processor {
  processNode(node: EngineNode, payload: any): Promise<ProcessResult>;
  processError(node: EngineNode, error: any): Promise<ErrorResult>;
}

/** Plug 3: Editor — asked during live edits */
export interface Editor {
  validateNodeAddition(node: ProposedNode): ValidationResult;
  validateEdgeAddition(edge: ProposedEdge, nodes: EngineNode[]): ValidationResult;
  validateNodeRemoval(id: string, affectedEdges: EngineEdge[]): ValidationResult;
}

/** A proposed node for live addition */
export interface ProposedNode {
  id: string;
  type: string;
  properties: Record<string, any>;
}

/** A proposed edge for live addition */
export interface ProposedEdge {
  id?: string;
  from: string;
  to: string;
  properties: Record<string, any>;
  scope: string | null;
}

/** Result of a single edit operation */
export interface EditResult {
  applied: boolean;
  errors: ValidationError[];
}

/** A batch of edits to apply atomically */
export interface EditBatch {
  add: (NodeDefinition | EdgeDefinition)[];
  remove: { type: 'node' | 'edge'; id: string }[];
}

/** Result of a batch edit */
export interface EditBatchResult {
  applied: boolean;
  changes: { added: string[]; removed: string[] };
  errors: ValidationError[];
  warnings: ValidationError[];
  state: {
    storesPreserved: boolean;
    gatesPreserved: boolean;
    joinsPreserved: boolean;
  };
}

// ── Side Effects ───────────────────────────────────────────
//
// Declared by grammar.yaml per type. Used by test() to honestly
// report what happens when a piece is tested in isolation.

export type SideEffectsLevel = 'none' | 'internal-only' | 'full';

/** Result of piece isolation testing */
export interface TestResult {
  pieceId: string;
  output: any;
  targets: Target[];
  contract: { valid: boolean; errors?: string[] };
  sideEffects: SideEffectsLevel;
  duration: number;   // milliseconds
  error?: string;
}

// ── Live Edit Sync ─────────────────────────────────────────────
//
// Optional interface that grammars can implement to sync
// their internal piece maps with engine nodes after edits.
// The runtime calls syncPieces() after successful edits.

export interface LiveEditSync {
  /** Sync grammar pieces with engine nodes after a live edit batch */
  syncPieces(engineNodes: EngineNode[], addedIds: string[], removedIds: string[]): void;
}

// ── Gate Resume ────────────────────────────────────────────────
//
// Result returned by resumeGate on the AppInstance/Servable.

export interface ResumeResult {
  resumed: boolean;
  gateId: string;
  branch?: string;
  events: LoggedEvent[];
  error?: string;
}
