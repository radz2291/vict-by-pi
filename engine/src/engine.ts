// ============================================================
// GRAPH ENGINE — The public API facade
// ============================================================
//
// One entry point. Wires all systems together.
// The consumer creates this, registers a grammar, loads a
// blueprint, and starts injecting — or uses live editing
// to build the graph incrementally.
//
// Three plugs: setValidator, setProcessor, setEditor.
// Higher layers fill them. GrammarDefinition is the legacy
// combined interface — registerGrammar() fills all three
// plugs from a single object.

import { NodeSystem } from './node.js';
import { EdgeSystem } from './edge.js';
import { CompositionSystem } from './composition.js';
import { Loader } from './loader.js';
import { Runtime } from './runtime.js';
import { EditorSystem } from './editor.js';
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
  Validator,
  Processor,
  Editor,
  EditResult,
  EditBatch,
  EditBatchResult,
  TestResult,
  NodeDefinition,
  EdgeDefinition,
  ProposedNode,
  ProposedEdge,
  ValidationError,
  ValidationResult,
  ProcessResult,
  ErrorResult,
  SideEffectsLevel,
} from './types.js';

export class GraphEngine {
  private nodes: NodeSystem;
  private edges: EdgeSystem;
  private composition: CompositionSystem;
  private loader: Loader;
  private runtime: Runtime;
  private editorSystem: EditorSystem;

  // Grammar registration (replaces GrammarSlot)
  private grammar: GrammarDefinition | null = null;

  // Monotonically increasing counter for auto-generated edge IDs.
  // Never decrements, even when edges are removed.
  // Prevents ID collisions after add/remove cycles.
  private edgeIdCounter: number = 0;

  // Separate plugs — can be set independently of GrammarDefinition
  private validatorPlug: Validator | null = null;
  private processorPlug: Processor | null = null;
  private editorPlug: Editor | null = null;

  constructor() {
    this.nodes = new NodeSystem();
    this.edges = new EdgeSystem(this.nodes);
    this.composition = new CompositionSystem(this.nodes);
    this.editorSystem = new EditorSystem(this.nodes, this.edges);
    this.loader = new Loader(this.nodes, this.edges, this.composition, this);
    this.runtime = new Runtime(this.nodes, this.edges, this);
  }

  // ── Grammar (legacy combined registration) ────────────────

  /** Register a grammar. Fills all three plugs. Replaces any previous grammar. */
  registerGrammar(grammar: GrammarDefinition): void {
    this.grammar = grammar;
    // Also fill the separate plugs from the grammar
    this.validatorPlug = grammar;
    this.processorPlug = grammar;
  }

  /** Get the currently active grammar */
  getGrammar(): GrammarDefinition | undefined {
    return this.grammar ?? undefined;
  }

  /** Check if a grammar is registered */
  isGrammarActive(): boolean {
    return this.grammar !== null;
  }

  /** Unregister the active grammar */
  unregisterGrammar(): void {
    this.grammar = null;
  }

  // ── Separate Plugs ────────────────────────────────────────

  /** Set the validator plug. Called by runtime during boot. */
  setValidator(validator: Validator): void {
    this.validatorPlug = validator;
  }

  /** Set the processor plug. Called by runtime during boot. */
  setProcessor(processor: Processor): void {
    this.processorPlug = processor;
  }

  /** Set the editor plug. Called by runtime during boot. */
  setEditor(editor: Editor): void {
    this.editorPlug = editor;
  }

  // ── Grammar Delegation (was GrammarSlot) ─────────────────

  /** Validate an edge using the grammar's rules */
  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult {
    if (!this.grammar) {
      return { valid: true, errors: [] };
    }
    return this.grammar.validateEdge(edge, nodes);
  }

  /** Validate the full graph using the grammar's rules */
  validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult {
    if (!this.grammar) {
      return { valid: true, errors: [] };
    }
    return this.grammar.validateGraph(nodes, edges);
  }

  /** Process a node using the grammar's processor */
  async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
    if (!this.grammar) {
      throw new Error(`No grammar registered — cannot process node: ${node.id}`);
    }
    return this.grammar.processNode(node, payload);
  }

  /** Handle an error using the grammar's error handler */
  async processError(node: EngineNode, error: any): Promise<ErrorResult> {
    if (!this.grammar) {
      return { action: 'stop' };
    }
    return this.grammar.processError(node, error);
  }

  // ── Loading ───────────────────────────────────────────────

  /** Load a blueprint. Clears existing graph first. */
  load(blueprint: BlueprintDefinition): LoadResult {
    this.edgeIdCounter = 0;
    const result = this.loader.load(blueprint);
    if (result.success) {
      this.edgeIdCounter = this.edges.size;
    }
    return result;
  }

  /** Load a blueprint with modules */
  loadWithModules(blueprint: BlueprintDefinition, modules: BlueprintDefinition[]): LoadResult {
    this.edgeIdCounter = 0;
    const result = this.loader.loadWithModules(blueprint, modules);
    if (result.success) {
      this.edgeIdCounter = this.edges.size;
    }
    return result;
  }

  // ── Execution ─────────────────────────────────────────────

  /** Inject data at a node. Starts the delivery loop. */
  async inject(nodeId: string, payload: any): Promise<void> {
    return this.runtime.inject(nodeId, payload);
  }

  /** Resume a suspended gate by injecting data into it. */
  async resume(gateId: string, payload: any, options?: { condition?: string; mergeOriginal?: boolean }): Promise<boolean> {
    return this.runtime.resume(gateId, payload, options);
  }

  /**
   * Generate a unique edge ID.
   * Uses a monotonically increasing counter that never decrements,
   * even when edges are removed.
   */
  private generateEdgeId(): string {
    return `__edge_${this.edgeIdCounter++}__`;
  }

  /** Get the list of currently suspended gate IDs. */
  getSuspendedGates(): string[] {
    return this.runtime.getSuspendedGates();
  }

  // ── Live Editing ──────────────────────────────────────────

  /** Add a single node to the running graph */
  addNode(nodeDef: NodeDefinition): EditResult {
    const proposed: ProposedNode = {
      id: nodeDef.id,
      type: nodeDef.type,
      properties: nodeDef.properties ?? {},
    };

    // Engine-internal validation
    const internalResult = this.editorSystem.validateNodeAddition(proposed);
    if (!internalResult.valid) {
      return { applied: false, errors: internalResult.errors };
    }

    // Grammar/editor plug validation
    if (this.editorPlug) {
      const plugResult = this.editorPlug.validateNodeAddition(proposed);
      if (!plugResult.valid) {
        return { applied: false, errors: plugResult.errors };
      }
    }

    // Apply
    this.nodes.create(nodeDef.id, nodeDef.type, nodeDef.properties ?? {});

    // Wire up composition
    if (nodeDef.children && nodeDef.children.length > 0) {
      for (const childId of nodeDef.children) {
        this.composition.addChild(nodeDef.id, childId);
      }
    }

    return { applied: true, errors: [] };
  }

  /** Remove a node from the running graph */
  removeNode(id: string): EditResult {
    const affectedEdges = [
      ...this.edges.getOutgoing(id),
      ...this.edges.getIncoming(id),
    ];

    // Engine-internal validation
    const internalResult = this.editorSystem.validateNodeRemoval(id, affectedEdges);
    if (!internalResult.valid) {
      return { applied: false, errors: internalResult.errors };
    }

    // Grammar/editor plug validation
    if (this.editorPlug) {
      const plugResult = this.editorPlug.validateNodeRemoval(id, affectedEdges);
      if (!plugResult.valid) {
        return { applied: false, errors: plugResult.errors };
      }
    }

    // Apply — clean up composition + delete node
    const node = this.nodes.read(id);
    if (node?.parent) {
      this.composition.removeChild(node.parent, id);
    }
    for (const childId of (node?.children ?? [])) {
      const child = this.nodes.read(childId);
      if (child) child.parent = null;
    }
    this.nodes.delete(id);

    return { applied: true, errors: [] };
  }

  /** Add a single edge to the running graph */
  addEdge(edgeDef: EdgeDefinition): EditResult {
    const proposed: ProposedEdge = {
      id: edgeDef.id,
      from: edgeDef.from,
      to: edgeDef.to,
      properties: edgeDef.properties ?? {},
      scope: edgeDef.scope ?? null,
    };

    const allNodes = this.nodes.list();

    // Engine-internal validation
    const internalResult = this.editorSystem.validateEdgeAddition(proposed, allNodes);
    if (!internalResult.valid) {
      return { applied: false, errors: internalResult.errors };
    }

    // Grammar/editor plug validation
    if (this.editorPlug) {
      const plugResult = this.editorPlug.validateEdgeAddition(proposed, allNodes);
      if (!plugResult.valid) {
        return { applied: false, errors: plugResult.errors };
      }
    }

    // Apply
    const edgeId = edgeDef.id ?? this.generateEdgeId();
    this.edges.create(
      edgeId,
      edgeDef.from,
      edgeDef.to,
      edgeDef.properties ?? {},
      edgeDef.scope ?? null,
    );

    return { applied: true, errors: [] };
  }

  /** Remove a single edge from the running graph */
  removeEdge(id: string): EditResult {
    // Engine-internal validation (returns warnings too)
    const internalResult = this.editorSystem.validateEdgeRemoval(id);
    if (!internalResult.valid) {
      return { applied: false, errors: internalResult.errors };
    }

    // Apply (warnings don't block removal)
    this.edges.delete(id);

    return { applied: true, errors: internalResult.errors }; // includes warnings
  }

  /** Apply a batch of edits atomically. All-or-nothing. */
  edit(batch: EditBatch): EditBatchResult {
    const added: string[] = [];
    const removed: string[] = [];
    const allErrors: ValidationError[] = [];

    // ── Phase 1: Validate EVERYTHING first ────────────────

    const virtualNodes = new Set<string>(this.nodes.list().map(n => n.id));
    const virtualRemovedEdges = new Set<string>();

    // Validate additions
    for (const item of batch.add) {
      if ('type' in item && item.type) {
        const nodeDef = item as NodeDefinition;
        const proposed: ProposedNode = {
          id: nodeDef.id,
          type: nodeDef.type,
          properties: nodeDef.properties ?? {},
        };

        const result = this.editorSystem.validateNodeAddition(proposed);
        if (!result.valid) {
          allErrors.push(...result.errors);
        }

        if (this.editorPlug) {
          const plugResult = this.editorPlug.validateNodeAddition(proposed);
          if (!plugResult.valid) {
            allErrors.push(...plugResult.errors);
          }
        }

        virtualNodes.add(nodeDef.id);
      } else {
        const edgeDef = item as EdgeDefinition;
        const proposed: ProposedEdge = {
          id: edgeDef.id,
          from: edgeDef.from,
          to: edgeDef.to,
          properties: edgeDef.properties ?? {},
          scope: edgeDef.scope ?? null,
        };

        if (!virtualNodes.has(edgeDef.from)) {
          allErrors.push({ message: `Edge source node not found: ${edgeDef.from}` });
        }
        if (!virtualNodes.has(edgeDef.to)) {
          allErrors.push({ message: `Edge target node not found: ${edgeDef.to}` });
        }

        const nodesExist = virtualNodes.has(edgeDef.from) && virtualNodes.has(edgeDef.to);
        if (nodesExist) {
          const fromReal = !!this.nodes.read(edgeDef.from);
          const toReal = !!this.nodes.read(edgeDef.to);
          if (fromReal && toReal) {
            const result = this.editorSystem.validateEdgeAddition(proposed, this.nodes.list());
            const filtered = result.errors.filter(
              e => !e.message.includes('source node not found') && !e.message.includes('target node not found')
            );
            if (filtered.length > 0) {
              allErrors.push(...filtered);
            }
          }
        }

        if (this.editorPlug) {
          const plugResult = this.editorPlug.validateEdgeAddition(proposed, this.nodes.list());
          if (!plugResult.valid) {
            allErrors.push(...plugResult.errors);
          }
        }
      }
    }

    // Validate removals
    for (const item of batch.remove) {
      if (item.type === 'node') {
        const affectedEdges = [
          ...this.edges.getOutgoing(item.id),
          ...this.edges.getIncoming(item.id),
        ].filter(e => !virtualRemovedEdges.has(e.id));

        const result = this.editorSystem.validateNodeRemoval(item.id, affectedEdges);
        if (!result.valid) {
          allErrors.push(...result.errors);
        }
        if (this.editorPlug) {
          const plugResult = this.editorPlug.validateNodeRemoval(item.id, affectedEdges);
          if (!plugResult.valid) {
            allErrors.push(...plugResult.errors);
          }
        }
      } else if (item.type === 'edge') {
        const result = this.editorSystem.validateEdgeRemoval(item.id);
        if (!result.valid) {
          allErrors.push(...result.errors);
        }
        virtualRemovedEdges.add(item.id);
      }
    }

    if (allErrors.length > 0) {
      return {
        applied: false,
        changes: { added: [], removed: [] },
        errors: allErrors,
        warnings: [],
        state: {
          storesPreserved: true,
          gatesPreserved: true,
          joinsPreserved: true,
        },
      };
    }

    // ── Post-validation checks: warnings (non-blocking) ──

    const allWarnings: ValidationError[] = [];

    for (const item of batch.add) {
      if (!('type' in item && item.type)) {
        const edgeDef = item as EdgeDefinition;
        const fromNode = this.nodes.read(edgeDef.from);
        const toNode = this.nodes.read(edgeDef.to);

        if (fromNode && toNode) {
          // Check: function with write behavior wired to the same store it writes to
          if (fromNode.type === 'function' && toNode.type === 'store') {
            const behavior = fromNode.properties?.behavior;
            const storeTarget = fromNode.properties?.store;
            if (behavior === 'write' && storeTarget === toNode.id) {
              allWarnings.push({
                message: `Function "${fromNode.id}" has write behavior targeting store "${toNode.id}". Adding this wire will cause duplicate entries — write behavior already stores data automatically.`,
                nodeId: fromNode.id,
                edgeId: edgeDef.id,
              });
            }
          }
        }
      }
    }

    // ── Phase 2: Apply all mutations ──────────────────────

    for (const item of batch.remove) {
      if (item.type === 'edge') {
        this.edges.delete(item.id);
        removed.push(item.id);
      }
    }
    for (const item of batch.remove) {
      if (item.type === 'node') {
        const rmNode = this.nodes.read(item.id);
        if (rmNode?.parent) {
          this.composition.removeChild(rmNode.parent, item.id);
        }
        for (const childId of (rmNode?.children ?? [])) {
          const child = this.nodes.read(childId);
          if (child) child.parent = null;
        }
        this.nodes.delete(item.id);
        removed.push(item.id);
      }
    }

    for (const item of batch.add) {
      if ('type' in item && item.type) {
        const nodeDef = item as NodeDefinition;
        this.nodes.create(nodeDef.id, nodeDef.type, nodeDef.properties ?? {});
        if (nodeDef.children && nodeDef.children.length > 0) {
          for (const childId of nodeDef.children) {
            this.composition.addChild(nodeDef.id, childId);
          }
        }
        added.push(nodeDef.id);
      }
    }
    for (const item of batch.add) {
      if (!('type' in item && item.type)) {
        const edgeDef = item as EdgeDefinition;
        const edgeId = edgeDef.id ?? this.generateEdgeId();
        this.edges.create(
          edgeId,
          edgeDef.from,
          edgeDef.to,
          edgeDef.properties ?? {},
          edgeDef.scope ?? null,
        );
        added.push(edgeId);
      }
    }

    return {
      applied: true,
      changes: { added, removed },
      errors: [],
      warnings: allWarnings,
      state: {
        storesPreserved: true,
        gatesPreserved: true,
        joinsPreserved: true,
      },
    };
  }

  // ── Piece Isolation Testing ───────────────────────────────

  async test(nodeId: string, payload: any): Promise<TestResult> {
    const start = performance.now();

    const node = this.nodes.read(nodeId);
    if (!node) {
      return {
        pieceId: nodeId,
        output: undefined,
        targets: [],
        contract: { valid: false, errors: ['Node not found'] },
        sideEffects: 'none',
        duration: performance.now() - start,
        error: `Node not found: ${nodeId}`,
      };
    }

    const processor = this.processorPlug ?? this.grammar;
    if (!processor) {
      return {
        pieceId: nodeId,
        output: undefined,
        targets: [],
        contract: { valid: false, errors: ['No processor registered'] },
        sideEffects: 'none',
        duration: performance.now() - start,
        error: 'No processor registered',
      };
    }

    // Resolve side-effects level from grammar schema
    const sideEffects = this.resolveSideEffects(node.type);

    try {
      const result = await processor.processNode(node, payload);

      const contractResult = this.validateTestContract(node, result.result);

      return {
        pieceId: nodeId,
        output: result.result,
        targets: result.targets,
        contract: contractResult,
        sideEffects,
        duration: performance.now() - start,
      };
    } catch (error) {
      return {
        pieceId: nodeId,
        output: undefined,
        targets: [],
        contract: { valid: false, errors: ['Processing error'] },
        sideEffects,
        duration: performance.now() - start,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /** Resolve side-effects level for a type from grammar schema data */
  private resolveSideEffects(nodeType: string): SideEffectsLevel {
    const schema = this.grammar?.getSchemaData?.();
    const typeDef = schema?.typeDefinitions?.find(t => t.name === nodeType);
    return typeDef?.sideEffects ?? 'internal-only'; // default: assume internal-only (safe honest default)
  }

  // ── Query ─────────────────────────────────────────────────

  getNode(id: string): EngineNode | undefined {
    return this.nodes.read(id);
  }

  getEdge(id: string): EngineEdge | undefined {
    return this.edges.read(id);
  }

  getAllNodes(filter?: { type?: string }): EngineNode[] {
    return this.nodes.list(filter);
  }

  getAllEdges(filter?: { from?: string; to?: string; scope?: string | null }): EngineEdge[] {
    return this.edges.list(filter);
  }

  getOutgoing(nodeId: string): EngineEdge[] {
    return this.edges.getOutgoing(nodeId);
  }

  getIncoming(nodeId: string): EngineEdge[] {
    return this.edges.getIncoming(nodeId);
  }

  getChildren(nodeId: string): EngineNode[] {
    return this.composition.getChildren(nodeId);
  }

  getParent(nodeId: string): EngineNode | null {
    return this.composition.getParent(nodeId);
  }

  flatten(nodeId: string): EngineNode[] {
    return this.composition.flatten(nodeId);
  }

  // ── Events ────────────────────────────────────────────────

  onEvent(listener: RuntimeEventListener): () => void {
    return this.runtime.onEvent(listener);
  }

  // ── Agent Queryability ────────────────────────────────────

  describe(): GrammarSchema {
    const grammar = this.grammar;
    if (!grammar) {
      return { id: 'none', types: [], validConnections: [] };
    }

    // If the grammar provides rich schema data, use it
    if (grammar.getSchemaData) {
      return grammar.getSchemaData();
    }

    // Fallback: basic schema from grammar identity
    return {
      id: grammar.id,
      types: grammar.types,
      validConnections: grammar.validConnections,
    };
  }

  getEventLog(): LoggedEvent[] {
    return this.runtime.getEventLog();
  }

  clearEventLog(): void {
    this.runtime.clearEventLog();
  }

  check(proposed: BlueprintDefinition): LoadResult {
    return this.loader.check(proposed);
  }

  // ── Debug ─────────────────────────────────────────────────

  get nodeCount(): number {
    return this.nodes.size;
  }

  get edgeCount(): number {
    return this.edges.size;
  }

  // ── Internal ──────────────────────────────────────────────

  private validateTestContract(node: EngineNode, output: any): { valid: boolean; errors?: string[] } {
    const outputName = node.properties?.output as string | undefined;
    if (!outputName) {
      return { valid: true };
    }

    if (output === undefined || output === null) {
      return { valid: false, errors: [`Output is null/undefined but piece declares output contract "${outputName}"`] };
    }

    return { valid: true };
  }
}