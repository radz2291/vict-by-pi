// ============================================================
// GRAPH ENGINE — The public API facade
// ============================================================
//
// One entry point. Wires all six systems together.
// The consumer creates this, registers a grammar, loads a
// blueprint, and starts injecting.

import { NodeSystem } from './node.js';
import { EdgeSystem } from './edge.js';
import { CompositionSystem } from './composition.js';
import { GrammarSlot } from './grammar-slot.js';
import { Loader } from './loader.js';
import { Runtime } from './runtime.js';
import type {
  GrammarDefinition,
  BlueprintDefinition,
  LoadResult,
  EngineNode,
  EngineEdge,
  RuntimeEvent,
  RuntimeEventListener,
  GrammarSchema,
  LoggedEvent,
} from './types.js';

export class GraphEngine {
  private nodes: NodeSystem;
  private edges: EdgeSystem;
  private composition: CompositionSystem;
  private grammarSlot: GrammarSlot;
  private loader: Loader;
  private runtime: Runtime;

  constructor() {
    this.nodes = new NodeSystem();
    this.edges = new EdgeSystem(this.nodes);
    this.composition = new CompositionSystem(this.nodes);
    this.grammarSlot = new GrammarSlot();
    this.loader = new Loader(this.nodes, this.edges, this.composition, this.grammarSlot);
    this.runtime = new Runtime(this.nodes, this.edges, this.grammarSlot);
  }

  // ── Grammar ───────────────────────────────────────────────

  /** Register a grammar. Replaces any previous grammar. */
  registerGrammar(grammar: GrammarDefinition): void {
    this.grammarSlot.register(grammar);
  }

  /** Get the currently active grammar */
  getGrammar(): GrammarDefinition | undefined {
    return this.grammarSlot.getGrammar();
  }

  // ── Loading ───────────────────────────────────────────────

  /** Load a blueprint. Clears existing graph first. */
  load(blueprint: BlueprintDefinition): LoadResult {
    return this.loader.load(blueprint);
  }

  /** Load a blueprint with modules */
  loadWithModules(blueprint: BlueprintDefinition, modules: BlueprintDefinition[]): LoadResult {
    return this.loader.loadWithModules(blueprint, modules);
  }

  // ── Execution ─────────────────────────────────────────────

  /** Inject data at a node. Starts the delivery loop. */
  async inject(nodeId: string, payload: any): Promise<void> {
    return this.runtime.inject(nodeId, payload);
  }

  // ── Query ─────────────────────────────────────────────────

  /** Get a node by ID */
  getNode(id: string): EngineNode | undefined {
    return this.nodes.read(id);
  }

  /** Get an edge by ID */
  getEdge(id: string): EngineEdge | undefined {
    return this.edges.read(id);
  }

  /** Get all nodes, optionally filtered by type */
  getAllNodes(filter?: { type?: string }): EngineNode[] {
    return this.nodes.list(filter);
  }

  /** Get all edges, optionally filtered */
  getAllEdges(filter?: { from?: string; to?: string; scope?: string | null }): EngineEdge[] {
    return this.edges.list(filter);
  }

  /** Get all edges leaving a node */
  getOutgoing(nodeId: string): EngineEdge[] {
    return this.edges.getOutgoing(nodeId);
  }

  /** Get all edges arriving at a node */
  getIncoming(nodeId: string): EngineEdge[] {
    return this.edges.getIncoming(nodeId);
  }

  /** Get direct children of a node */
  getChildren(nodeId: string): EngineNode[] {
    return this.composition.getChildren(nodeId);
  }

  /** Get the parent of a node */
  getParent(nodeId: string): EngineNode | null {
    return this.composition.getParent(nodeId);
  }

  /** Get all descendants of a node (recursive) */
  flatten(nodeId: string): EngineNode[] {
    return this.composition.flatten(nodeId);
  }

  // ── Events ────────────────────────────────────────────────

  /** Listen to runtime events */
  onEvent(listener: RuntimeEventListener): () => void {
    return this.runtime.onEvent(listener);
  }

  // ── Agent Queryability ────────────────────────────────────

  /** Describe the registered grammar */
  describe(): GrammarSchema {
    const grammar = this.grammarSlot.getGrammar();
    if (!grammar) {
      return { id: 'none', types: [], validConnections: [] };
    }
    return {
      id: grammar.id,
      types: grammar.types,
      validConnections: grammar.validConnections,
    };
  }

  /** Get the recorded event log */
  getEventLog(): LoggedEvent[] {
    return this.runtime.getEventLog();
  }

  /** Clear the event log */
  clearEventLog(): void {
    this.runtime.clearEventLog();
  }

  /** Validate a proposed blueprint without loading it */
  check(proposed: BlueprintDefinition): LoadResult {
    return this.loader.check(proposed);
  }

  // ── Debug ─────────────────────────────────────────────────

  /** Total node count */
  get nodeCount(): number {
    return this.nodes.size;
  }

  /** Total edge count */
  get edgeCount(): number {
    return this.edges.size;
  }
}
