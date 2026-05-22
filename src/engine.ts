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
import { GrammarSlot } from './grammar-slot.js';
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
} from './types.js';

export class GraphEngine {
  private nodes: NodeSystem;
  private edges: EdgeSystem;
  private composition: CompositionSystem;
  private grammarSlot: GrammarSlot;
  private loader: Loader;
  private runtime: Runtime;
  private editorSystem: EditorSystem;

  // Separate plugs — can be set independently of GrammarDefinition
  private validatorPlug: Validator | null = null;
  private processorPlug: Processor | null = null;
  private editorPlug: Editor | null = null;

  constructor() {
    this.nodes = new NodeSystem();
    this.edges = new EdgeSystem(this.nodes);
    this.composition = new CompositionSystem(this.nodes);
    this.grammarSlot = new GrammarSlot();
    this.editorSystem = new EditorSystem(this.nodes, this.edges);
    this.loader = new Loader(this.nodes, this.edges, this.composition, this.grammarSlot);
    this.runtime = new Runtime(this.nodes, this.edges, this.grammarSlot);
  }

  // ── Grammar (legacy combined registration) ────────────────

  /** Register a grammar. Fills all three plugs. Replaces any previous grammar. */
  registerGrammar(grammar: GrammarDefinition): void {
    this.grammarSlot.register(grammar);
    // Also fill the separate plugs from the grammar
    this.validatorPlug = grammar;
    this.processorPlug = grammar;
  }

  /** Get the currently active grammar */
  getGrammar(): GrammarDefinition | undefined {
    return this.grammarSlot.getGrammar();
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
    // Remove from parent's children list
    const node = this.nodes.read(id);
    if (node?.parent) {
      this.composition.removeChild(node.parent, id);
    }
    // Remove any children that point to this node as parent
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
    const edgeId = edgeDef.id ?? `__edge_${this.edges.size}__`;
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

    // Track "virtually added" nodes for cross-reference in batch
    const virtualNodes = new Set<string>(this.nodes.list().map(n => n.id));
    // Track "virtually removed" edges so node removal validation can account for them
    const virtualRemovedEdges = new Set<string>();

    // Validate additions
    for (const item of batch.add) {
      if ('type' in item && item.type) {
        // Node addition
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

        // Track for batch cross-reference
        virtualNodes.add(nodeDef.id);
      } else {
        // Edge addition
        const edgeDef = item as EdgeDefinition;
        const proposed: ProposedEdge = {
          id: edgeDef.id,
          from: edgeDef.from,
          to: edgeDef.to,
          properties: edgeDef.properties ?? {},
          scope: edgeDef.scope ?? null,
        };

        // Check nodes exist (in real graph or virtually added in this batch)
        if (!virtualNodes.has(edgeDef.from)) {
          allErrors.push({ message: `Edge source node not found: ${edgeDef.from}` });
        }
        if (!virtualNodes.has(edgeDef.to)) {
          allErrors.push({ message: `Edge target node not found: ${edgeDef.to}` });
        }

        // Skip cycle detection if nodes don't exist
        const nodesExist = virtualNodes.has(edgeDef.from) && virtualNodes.has(edgeDef.to);
        if (nodesExist) {
          // Only check cycle if both nodes exist in the REAL graph (not just virtual)
          const fromReal = !!this.nodes.read(edgeDef.from);
          const toReal = !!this.nodes.read(edgeDef.to);
          if (fromReal && toReal) {
            const result = this.editorSystem.validateEdgeAddition(proposed, this.nodes.list());
            // Filter out "source not found" / "target not found" errors (we already checked)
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
        // Account for edges being removed in the same batch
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

    // If anything failed, nothing applies
    if (allErrors.length > 0) {
      return {
        applied: false,
        changes: { added: [], removed: [] },
        errors: allErrors,
        state: {
          storesPreserved: true,
          gatesPreserved: true,
          joinsPreserved: true,
        },
      };
    }

    // ── Phase 2: Apply all mutations ──────────────────────

    // Apply removals first (edges before nodes)
    for (const item of batch.remove) {
      if (item.type === 'edge') {
        this.edges.delete(item.id);
        removed.push(item.id);
      }
    }
    for (const item of batch.remove) {
      if (item.type === 'node') {
        // Clean up composition references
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

    // Apply additions (nodes before edges)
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
        const edgeId = edgeDef.id ?? `__edge_${this.edges.size}__`;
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
      state: {
        storesPreserved: true,
        gatesPreserved: true,
        joinsPreserved: true,
      },
    };
  }

  // ── Piece Isolation Testing ───────────────────────────────

  /**
   * Test a piece in isolation. No graph traversal. No state mutation.
   * No events emitted. Pure evaluation.
   */
  async test(nodeId: string, payload: any): Promise<TestResult> {
    const start = performance.now();

    const node = this.nodes.read(nodeId);
    if (!node) {
      return {
        pieceId: nodeId,
        output: undefined,
        targets: [],
        contract: { valid: false, errors: ['Node not found'] },
        sideEffects: false,
        duration: performance.now() - start,
        error: `Node not found: ${nodeId}`,
      };
    }

    // Get the processor — either from the plug or from grammar slot
    const processor = this.processorPlug ?? this.grammarSlot.getGrammar();
    if (!processor) {
      return {
        pieceId: nodeId,
        output: undefined,
        targets: [],
        contract: { valid: false, errors: ['No processor registered'] },
        sideEffects: false,
        duration: performance.now() - start,
        error: 'No processor registered',
      };
    }

    try {
      const result = await processor.processNode(node, payload);

      // Check if there's contract validation available
      const contractResult = this.validateTestContract(node, result.result);

      return {
        pieceId: nodeId,
        output: result.result,
        targets: result.targets,
        contract: contractResult,
        sideEffects: false,
        duration: performance.now() - start,
      };
    } catch (error) {
      return {
        pieceId: nodeId,
        output: undefined,
        targets: [],
        contract: { valid: false, errors: ['Processing error'] },
        sideEffects: false,
        duration: performance.now() - start,
        error: error instanceof Error ? error.message : String(error),
      };
    }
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

  // ── Internal ──────────────────────────────────────────────

  /**
   * Validate test output against a declared contract (if any).
   * Basic structural check — language modules do deeper enforcement.
   */
  private validateTestContract(node: EngineNode, output: any): { valid: boolean; errors?: string[] } {
    // If the node has no output contract declared, skip validation
    const outputName = node.properties?.output as string | undefined;
    if (!outputName) {
      return { valid: true };
    }

    // If we have a validator plug with contract resolution, we could check
    // For now, basic presence check
    if (output === undefined || output === null) {
      return { valid: false, errors: [`Output is null/undefined but piece declares output contract "${outputName}"`] };
    }

    return { valid: true };
  }
}
