// ============================================================
// LOADING SYSTEM — Read blueprint, build graph, validate
// ============================================================
//
// Translates a declaration into live nodes and edges.
// Reads structure. Doesn't interpret meaning.
// Grammar handles all validation.

import type { BlueprintDefinition, LoadResult, ValidationError } from './types.js';
import { NodeSystem } from './node.js';
import { EdgeSystem } from './edge.js';
import { CompositionSystem } from './composition.js';
import type { GraphEngine } from './engine.js';

export class Loader {
  private nodeSystem: NodeSystem;
  private edgeSystem: EdgeSystem;
  private compositionSystem: CompositionSystem;
  private engine: GraphEngine;

  constructor(
    nodeSystem: NodeSystem,
    edgeSystem: EdgeSystem,
    compositionSystem: CompositionSystem,
    engine: GraphEngine
  ) {
    this.nodeSystem = nodeSystem;
    this.edgeSystem = edgeSystem;
    this.compositionSystem = compositionSystem;
    this.engine = engine;
  }

  /** Load a blueprint into the graph. Clears existing graph first. */
  load(blueprint: BlueprintDefinition): LoadResult {
    return this.loadWithModules(blueprint, []);
  }

  /** Validate a proposed blueprint without modifying the loaded graph */
  check(proposed: BlueprintDefinition): LoadResult {
    const tempNodes = new NodeSystem();
    const tempEdges = new EdgeSystem(tempNodes);
    const tempComposition = new CompositionSystem(tempNodes);

    const allNodes = [...proposed.nodes];
    const allEdges = [...proposed.edges];

    const seenIds = new Set<string>();
    for (const nodeDef of allNodes) {
      if (seenIds.has(nodeDef.id)) {
        return { success: false, errors: [{ message: `Duplicate node ID: ${nodeDef.id}` }], nodeCount: 0, edgeCount: 0 };
      }
      seenIds.add(nodeDef.id);
    }

    for (const nodeDef of allNodes) {
      tempNodes.create(nodeDef.id, nodeDef.type, nodeDef.properties ?? {});
    }

    for (const nodeDef of allNodes) {
      if (nodeDef.children && nodeDef.children.length > 0) {
        for (const childId of nodeDef.children) {
          try {
            tempComposition.addChild(nodeDef.id, childId);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            return { success: false, errors: [{ message: `Composition error for ${nodeDef.id}: ${msg}` }], nodeCount: 0, edgeCount: 0 };
          }
        }
      }
    }

    let edgeIndex = 0;
    for (const edgeDef of allEdges) {
      const edgeId = edgeDef.id ?? `__edge_${edgeIndex}__`;
      edgeIndex++;

      let edge;
      try {
        edge = tempEdges.create(
          edgeId,
          edgeDef.from,
          edgeDef.to,
          edgeDef.properties ?? {},
          edgeDef.scope ?? null
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { success: false, errors: [{ message: `Edge creation failed (${edgeDef.from} → ${edgeDef.to}): ${msg}` }], nodeCount: 0, edgeCount: 0 };
      }

      const nodes = tempNodes.list();
      const validation = this.engine.validateEdge(edge, nodes);
      if (!validation.valid) {
        return { success: false, errors: validation.errors, nodeCount: 0, edgeCount: 0 };
      }
    }

    const allCreatedNodes = tempNodes.list();
    const allCreatedEdges = tempEdges.list();
    const graphValidation = this.engine.validateGraph(allCreatedNodes, allCreatedEdges);

    if (!graphValidation.valid) {
      return { success: false, errors: graphValidation.errors, nodeCount: 0, edgeCount: 0 };
    }

    return {
      success: true,
      errors: [],
      nodeCount: allCreatedNodes.length,
      edgeCount: allCreatedEdges.length,
    };
  }

  /** Load a blueprint with optional modules. Merges before validation. */
  loadWithModules(root: BlueprintDefinition, modules: BlueprintDefinition[]): LoadResult {
    this.edgeSystem.clear();
    this.nodeSystem.clear();

    const allNodes = [...root.nodes];
    const allEdges = [...root.edges];

    for (const mod of modules) {
      allNodes.push(...mod.nodes);
      allEdges.push(...mod.edges);
    }

    const seenIds = new Set<string>();
    for (const nodeDef of allNodes) {
      if (seenIds.has(nodeDef.id)) {
        return this.fail(`Duplicate node ID: ${nodeDef.id}`);
      }
      seenIds.add(nodeDef.id);
    }

    for (const nodeDef of allNodes) {
      this.nodeSystem.create(nodeDef.id, nodeDef.type, nodeDef.properties ?? {});
    }

    for (const nodeDef of allNodes) {
      if (nodeDef.children && nodeDef.children.length > 0) {
        for (const childId of nodeDef.children) {
          try {
            this.compositionSystem.addChild(nodeDef.id, childId);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            return this.fail(`Composition error for ${nodeDef.id}: ${msg}`);
          }
        }
      }
    }

    let edgeIndex = 0;
    for (const edgeDef of allEdges) {
      const edgeId = edgeDef.id ?? `__edge_${edgeIndex}__`;
      edgeIndex++;

      let edge;
      try {
        edge = this.edgeSystem.create(
          edgeId,
          edgeDef.from,
          edgeDef.to,
          edgeDef.properties ?? {},
          edgeDef.scope ?? null
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return this.fail(`Edge creation failed (${edgeDef.from} → ${edgeDef.to}): ${msg}`);
      }

      const nodes = this.nodeSystem.list();
      const validation = this.engine.validateEdge(edge, nodes);
      if (!validation.valid) {
        return this.failFromValidation(validation.errors);
      }
    }

    const allCreatedNodes = this.nodeSystem.list();
    const allCreatedEdges = this.edgeSystem.list();
    const graphValidation = this.engine.validateGraph(allCreatedNodes, allCreatedEdges);
    if (!graphValidation.valid) {
      this.edgeSystem.clear();
      this.nodeSystem.clear();
      return this.failFromValidation(graphValidation.errors);
    }

    return {
      success: true,
      errors: [],
      nodeCount: allCreatedNodes.length,
      edgeCount: allCreatedEdges.length,
    };
  }

  private fail(message: string): LoadResult {
    this.edgeSystem.clear();
    this.nodeSystem.clear();
    return { success: false, errors: [{ message }], nodeCount: 0, edgeCount: 0 };
  }

  private failFromValidation(errors: ValidationError[]): LoadResult {
    this.edgeSystem.clear();
    this.nodeSystem.clear();
    return { success: false, errors, nodeCount: 0, edgeCount: 0 };
  }
}