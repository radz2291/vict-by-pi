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
      return { result: payload, targets: [] };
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
        return { result: payload, targets: [] };
    }
  }

  async processError(node: EngineNode, error: any): Promise<ErrorResult> {
    await this.effectRunner.runErrorEffect(node.id, error);
    return { action: 'stop' };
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