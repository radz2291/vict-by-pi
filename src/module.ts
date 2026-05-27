// ============================================================
// APP MODULE — The Layer 2 implementation (v2 — YAML-driven)
// ============================================================
//
// Implements GrammarDefinition from Layer 1.
// Types, connection rules, and effect phases come from
// parsed grammar.yaml data — no hardcoded constants.

import type {
  GrammarDefinition,
  EngineNode,
  EngineEdge,
  ProcessResult,
  ErrorResult,
  ValidationResult,
  GrammarBootData,
  BootableGrammar,
  GrammarSchema,
  GrammarTypeDefinition as EngineTypeDefinition,
  GrammarPropertyDefinition as EnginePropertyDefinition,
  ContractDefinition as EngineContractDefinition,
  ContractFieldDefinition as EngineContractFieldDefinition,
  BehaviorDefinition as EngineBehaviorDefinition,
  GuideDefinition as EngineGuideDefinition,
  GuideProcedure as EngineGuideProcedure,
} from '@vict/engine';
import type { AppPiece, AppFlow, AppEffect, ProcessorContext, GrammarEvent, ContractDefinition } from './types.js';
import { validateEdge, validateGraph } from '@vict/grammar';
import { StateManager } from './state.js';
import { HandlerRegistry } from './handler-registry.js';
import { EffectRunner } from './effects.js';
import { processInput } from './processors/source.js';
import { processFunction } from './processors/function.js';
import { processOutput } from './processors/sink.js';
import { processData } from './processors/store.js';
import { processExternal } from './processors/external.js';
import { processFan } from './processors/fan.js';
import { processJoin } from './processors/join.js';
import { processGate } from './processors/gate.js';

export { StateManager } from './state.js';
export { HandlerRegistry } from './handler-registry.js';
export { EffectRunner } from './effects.js';

// ── Grammar Data (from parser) ──────────────────────────────

export interface GrammarData {
  id: string;
  types: string[];
  validConnections: [string, string][];
  effectPhases: Map<string, string>;
  /** Contract definitions from grammar.yaml */
  contracts?: ContractDefinition[];
  /** Rich type definitions for agent discovery */
  typeDefinitions?: TypeDefinition[];
  /** Behavior definitions for agent discovery */
  behaviors?: BehaviorDefinition[];
  /** Guide definitions for agent discovery */
  guide?: GuideData;
}

/** Type definition from grammar.yaml for agent discovery */
export interface TypeDefinition {
  name: string;
  description: string;
  connectsTo: string[];
  properties: { name: string; description?: string; values?: string[]; type?: string }[];
  processor?: string;
  outputFormat?: string;
  sideEffects?: 'none' | 'internal-only' | 'full';
}

/** Behavior definition for agent discovery */
export interface BehaviorDefinition {
  name: string;
  description: string;
  body?: string;
  fields?: BehaviorFieldDefinition[];
}

/** Behavior field schema */
export interface BehaviorFieldDefinition {
  name: string;
  type: string;
  required: boolean;
  description: string;
}

/** Guide data for agent discovery */
export interface GuideData {
  procedures?: Record<string, { steps: string[]; pitfalls?: string[] } >;
  rules?: string[];
  /** Edge property documentation (error, on, carries) */
  'edge-properties'?: Record<string, any>;
}

// ── App Grammar ─────────────────────────────────────────────

export class AppGrammar implements BootableGrammar {
  // Grammar identity — from parsed grammar.yaml
  readonly id: string;
  readonly types: string[];
  readonly validConnections: [string, string][];
  readonly effectPhases: Map<string, string>;

  // Grammar state — populated by loadBlueprint()
  pieces = new Map<string, AppPiece>();
  flows = new Map<string, AppFlow>();
  effects = new Map<string, AppEffect[]>();

  // Contract definitions
  contracts: Map<string, ContractDefinition> = new Map();

  // Rich grammar data for agent discovery
  private typeDefinitions: TypeDefinition[] = [];
  private behaviorDefs: BehaviorDefinition[] = [];
  private guideData: GuideData | undefined;

  // Sub-systems
  stateManager: StateManager;
  handlerRegistry: HandlerRegistry;
  effectRunner: EffectRunner;

  // Edge system reference (set during load)
  private getOutgoingFn: (nodeId: string) => EngineEdge[] = () => [];
  private getIncomingFn: (nodeId: string) => EngineEdge[] = () => [];

  // Event listeners
  private eventListeners: ((event: GrammarEvent) => void)[] = [];

  // Execution state
  executionFlow: string | null = null;

  constructor(
    grammarData?: GrammarData,
    handlerRegistry?: HandlerRegistry,
    stateManager?: StateManager
  ) {
    this.id = grammarData?.id ?? 'ara-app';
    this.types = grammarData?.types ?? ['source', 'function', 'store', 'sink', 'external'];
    this.validConnections = grammarData?.validConnections ?? [
      ['source', 'function'],
      ['function', 'function'],
      ['function', 'sink'],
      ['function', 'store'],
      ['store', 'function'],
      ['function', 'external'],
      ['external', 'function'],
    ];
    this.effectPhases = grammarData?.effectPhases ?? new Map();

    this.handlerRegistry = handlerRegistry ?? new HandlerRegistry();
    this.stateManager = stateManager ?? new StateManager();
    this.effectRunner = new EffectRunner([], this.handlerRegistry, this.stateManager, this.effectPhases);

    // Store contracts
    if (grammarData?.contracts) {
      for (const contract of grammarData.contracts) {
        this.contracts.set(contract.name, contract);
      }
    }

    // Store rich grammar data for agent discovery
    this.typeDefinitions = grammarData?.typeDefinitions ?? [];
    this.behaviorDefs = grammarData?.behaviors ?? [];
    this.guideData = grammarData?.guide;
  }

  // ── Blueprint Loading ─────────────────────────────────────

  /** Load a blueprint into the grammar. Must be called before running. */
  loadBlueprint(blueprint: {
    pieces: AppPiece[];
    flows: AppFlow[];
    effects: AppEffect[];
  }, getOutgoing: (nodeId: string) => EngineEdge[]): void {
    // Clear previous state
    this.pieces.clear();
    this.flows.clear();
    this.effects.clear();

    // Load pieces
    for (const piece of blueprint.pieces) {
      this.pieces.set(piece.id, piece);
    }

    // Load flows
    for (const flow of blueprint.flows) {
      this.flows.set(flow.name, flow);
    }

    // Load effects
    this.effectRunner = new EffectRunner(
      blueprint.effects,
      this.handlerRegistry,
      this.stateManager,
      this.effectPhases
    );

    // Initialize state manager
    this.stateManager.init(blueprint.pieces);

    // Store edge lookup
    this.getOutgoingFn = getOutgoing;
  }

  /** Store getIncoming reference (called externally when edge system is available) */
  setIncomingLookup(fn: (nodeId: string) => EngineEdge[]): void {
    this.getIncomingFn = fn;
  }

  // ── BootableGrammar Lifecycle ─────────────────────────────

  /** Pre-load: populate pieces/flows for validation during engine.load() */
  preBoot(data: GrammarBootData): void {
    for (const piece of (data.pieces ?? [])) {
      this.pieces.set(piece.id, piece);
    }
    for (const flow of (data.flows ?? [])) {
      this.flows.set(flow.name, flow);
    }
  }

  /** Post-load: full initialization with engine edge access */
  boot(data: GrammarBootData, getOutgoing: (nodeId: string) => EngineEdge[]): void {
    this.loadBlueprint(
      {
        pieces: data.pieces ?? [],
        flows: data.flows ?? [],
        effects: data.effects ?? [],
      },
      getOutgoing
    );
  }

  // ── GrammarDefinition Implementation ──────────────────────

  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult {
    return validateEdge(edge, nodes, (id) => this.pieces.get(id), this.validConnections, this.contracts);
  }

  validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult {
    return validateGraph(
      nodes, edges,
      (id) => this.pieces.get(id),
      this.validConnections,
      this.types
    );
  }

  async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
    const piece = this.pieces.get(node.id);
    if (!piece) {
      // Unknown piece: forward to outgoing edges (e.g., edit-added nodes)
      const outgoing = this.getOutgoingFn(node.id);
      const targets = outgoing.map(edge => ({ edgeId: edge.id, payload }));
      return { result: payload, targets };
    }

    const ctx: ProcessorContext = {
      pieces: this.pieces,
      flows: this.flows,
      effects: new Map(),
      stateManager: this.stateManager,
      handlerRegistry: this.handlerRegistry,
      effectRunner: this.effectRunner,
      getOutgoing: this.getOutgoingFn,
      getIncoming: this.getIncomingFn,
      emitEvent: (event) => this.emitEvent(event),
      executionFlow: this.executionFlow,
    };

    switch (piece.type) {
      case 'source':   return processInput(node, payload, ctx);
      case 'function': return processFunction(node, payload, ctx);
      case 'sink':     return processOutput(node, payload, ctx);
      case 'store':    return processData(node, payload, ctx);
      case 'external': return processExternal(node, payload, ctx);
      case 'fan':      return processFan(node, payload, ctx);
      case 'join':     return processJoin(node, payload, ctx);
      case 'gate':     return processGate(node, payload, ctx);
      default:
        // Unknown type: forward payload to all outgoing edges
        // This allows AppGrammar to be used as a stand-in for types
        // it doesn't natively support (e.g., in multi-language tests)
        const outgoing = this.getOutgoingFn(node.id);
        const targets = outgoing.map(edge => ({ edgeId: edge.id, payload }));
        return { result: payload, targets };
    }
  }

  async processError(node: EngineNode, error: any): Promise<ErrorResult> {
    await this.effectRunner.runErrorEffect(node.id, error);
    return { action: 'stop' };
  }

  // ── Schema Data (for agent discovery) ───────────────────────

  getSchemaData(): GrammarSchema {
    // Build type information map from stored typeDefinitions
    const typeDefs: Record<string, EngineTypeDefinition> = {};
    for (const td of this.typeDefinitions) {
      typeDefs[td.name] = {
        ...td,
        properties: td.properties.map(p => ({
          name: p.name,
          description: p.description,
          values: p.values,
          type: p.type,
        })),
      };
    }

    // Convert contract definitions for schema
    const contracts: EngineContractDefinition[] | undefined = this.contracts.size > 0
      ? [...this.contracts.values()].map(c => ({
          name: c.name,
          fields: c.fields.map(f => ({
            name: f.name,
            type: f.type,
            required: f.required,
            values: f.values,
            of: f.of,
          })),
        }))
      : undefined;

    // Convert guide data
    const guide: EngineGuideDefinition | undefined = this.guideData
      ? {
          procedures: this.guideData.procedures
            ? Object.fromEntries(
                Object.entries(this.guideData.procedures).map(([k, v]) => [
                  k,
                  { steps: v.steps, pitfalls: v.pitfalls },
                ])
              )
            : undefined,
          rules: this.guideData.rules,
          'edge-properties': (this.guideData as any)['edge-properties'],
        }
      : undefined;

    return {
      id: this.id,
      types: this.types,
      validConnections: this.validConnections,
      typeDefinitions: this.typeDefinitions.map(td => ({
        name: td.name,
        description: td.description,
        connectsTo: td.connectsTo,
        properties: td.properties.map(p => ({
          name: p.name,
          description: p.description,
          values: p.values,
          type: p.type,
        })),
        processor: td.processor,
        outputFormat: (td as any).outputFormat,
      })),
      contracts,
      behaviors: this.behaviorDefs.length > 0 ? this.behaviorDefs : undefined,
      guide,
    };
  }

  // ── Events ────────────────────────────────────────────────

  onEvent(listener: (event: GrammarEvent) => void): () => void {
    this.eventListeners.push(listener);
    return () => {
      this.eventListeners = this.eventListeners.filter(l => l !== listener);
    };
  }

  private emitEvent(event: GrammarEvent): void {
    for (const listener of this.eventListeners) {
      listener(event);
    }
  }

  // ── Live Edit Sync ──────────────────────────────────────

  /**
   * Sync grammar pieces with engine nodes after a live edit.
   * Adds Piece entries for new nodes, removes entries for deleted nodes.
   * This is called by the runtime after engine.edit() succeeds.
   */
  syncPieces(engineNodes: EngineNode[], addedIds: string[], removedIds: string[]): void {
    // Remove deleted pieces
    for (const id of removedIds) {
      this.pieces.delete(id);
      this.stateManager.clear(id);
    }

    // Add pieces for new nodes that aren't already in the pieces map
    for (const node of engineNodes) {
      if (addedIds.includes(node.id) && !this.pieces.has(node.id)) {
        const piece: AppPiece = {
          id: node.id,
          type: node.type,
          does: node.properties?.does ?? `Live-edited ${node.type}`,
          properties: node.properties ?? {},
        };
        this.pieces.set(node.id, piece);

        // Initialize state manager for store-type pieces
        if (node.type === 'store') {
          this.stateManager.init([piece]);
        }
      }
    }
  }

  // ── Flow Scoping ──────────────────────────────────────────

  /** Set the active execution flow (for scoping) */
  setExecutionFlow(flowName: string | null): void {
    this.executionFlow = flowName;
  }

  /** Auto-detect which flow a piece belongs to */
  detectFlowForPiece(pieceId: string): string | null {
    for (const [flowName, flow] of this.flows) {
      for (const conn of flow.connections) {
        if (conn.from === pieceId || conn.to === pieceId) {
          return flowName;
        }
      }
    }
    return null;
  }
}

// ── Language Factory ──────────────────────────────────────────
// Standard factory for the runtime CLI to construct this grammar.
// Convention: @vict/lang-app exports createLanguage().

import type { LanguageFactoryConfig, LanguageFactoryResult } from '@vict/grammar';

export async function createLanguage(config: LanguageFactoryConfig): Promise<LanguageFactoryResult> {
  const { parsedGrammar, parsedBlueprint, appDir, config: langConfig } = config;

  const grammarData: GrammarData = {
    id: parsedGrammar.id,
    types: parsedGrammar.types.map(t => t.name),
    validConnections: parsedGrammar.validConnections,
    effectPhases: new Map(parsedGrammar.effectTypes.map(e => [e.name, e.phase])),
    contracts: parsedGrammar.contracts as any,
    typeDefinitions: parsedGrammar.types,
    behaviors: parsedGrammar.behaviors,
    guide: parsedGrammar.guide as any,
  };
  const grammar = new AppGrammar(grammarData);

  // Discover and register handlers from convention-based directories
  const handlerDir = langConfig?.handlers
    ? String(langConfig.handlers).replace(/\/\*+\.ts$/, '').replace(/\/+$/, '')
    : 'handlers';
  const effectDir = langConfig?.effects
    ? String(langConfig.effects).replace(/\/\*+\.ts$/, '').replace(/\/+$/, '')
    : 'effects';

  await discoverAndRegisterHandlers(grammar, appDir, handlerDir, effectDir);

  return { grammar, parsedBlueprint };
}

async function discoverAndRegisterHandlers(
  grammar: AppGrammar,
  baseDir: string,
  handlerDir: string,
  effectDir: string,
): Promise<void> {
  const { readdirSync, existsSync } = await import('node:fs');
  const { resolve, join, parse: parsePath } = await import('node:path');
  const { pathToFileURL } = await import('node:url');

  async function loadDir(dir: string): Promise<Record<string, any>> {
    const result: Record<string, any> = {};
    const fullDir = join(baseDir, dir);
    if (!existsSync(fullDir)) return result;

    const files = readdirSync(fullDir).filter(f => f.endsWith('.ts') || f.endsWith('.js'));
    for (const file of files) {
      const name = parsePath(file).name;
      const fullPath = resolve(fullDir, file);
      try {
        const mod = await import(pathToFileURL(fullPath).href);
        if (mod.handler) result[name] = mod.handler;
        else if (mod.default) result[name] = mod.default;
      } catch (err) {
        console.warn(`Warning: Could not import ${dir}/${file}: ${err instanceof Error ? err.message : err}`);
      }
    }
    return result;
  }

  const handlers = await loadDir(handlerDir);
  for (const [name, handler] of Object.entries(handlers)) {
    grammar.handlerRegistry.registerHandler(name, handler);
  }

  const effectHandlers = await loadDir(effectDir);
  for (const [name, handler] of Object.entries(effectHandlers)) {
    grammar.handlerRegistry.registerEffectHandler(name, handler);
  }
}