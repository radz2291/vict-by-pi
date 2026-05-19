// ============================================================
// MULTI-RUNTIME — Boots multi-grammar apps
// ============================================================
//
// One function: bootMulti(config) → MultiAppInstance
// Reads app.yaml, merges pre-built grammars + pre-parsed blueprints,
// runs one engine. Grammar-agnostic — no grammar-specific imports.
//
// Each grammar provides its own instance + parsed blueprint.
// The runtime handles: merge, validation, boot lifecycle, engine load.

import { GraphEngine } from '@vict/engine';
import type { RuntimeEvent, GrammarDefinition, GrammarBootData, BootableGrammar } from '@vict/engine';
import { parseAppYaml } from './app-parser.js';
import { CombinedGrammar } from './combined-grammar.js';
import type { MultiBootConfig, MultiAppInstance, ParsedBlueprintData } from './types.js';

// ── Grammar Entry ───────────────────────────────────────────
//
// What each grammar provides to bootMulti.
// Built by the grammar's factory function (e.g. createAppFlowEntry).

export interface GrammarEntry {
  /** Pre-built grammar instance */
  grammar: GrammarDefinition;
  /** Pre-parsed blueprint data */
  parsedBlueprint: ParsedBlueprintData;
}

// ── bootMulti() ─────────────────────────────────────────────

export async function bootMulti(config: MultiBootConfig): Promise<MultiAppInstance> {
  // 1. Parse app.yaml
  const app = parseAppYaml(config.appYaml);

  // 2. Collect grammar entries
  const grammarDefs = new Map<string, GrammarDefinition>();
  const typeOwnership = new Map<string, string>();
  const mergedNodes: any[] = [];
  const mergedEdges: any[] = [];
  const bootDataMap = new Map<string, ParsedBlueprintData>();

  for (const grammarEntry of app.grammars) {
    const entry = config.grammars[grammarEntry.id];
    if (!entry) {
      throw new Error(`Missing grammar entry for "${grammarEntry.id}"`);
    }

    const grammar = entry.grammar;
    const parsedBlueprint = entry.parsedBlueprint;

    // Register type ownership (check for conflicts)
    for (const type of grammar.types) {
      if (typeOwnership.has(type)) {
        const existingOwner = typeOwnership.get(type);
        throw new Error(`Type conflict: "${type}" defined by both "${existingOwner}" and "${grammarEntry.id}"`);
      }
      typeOwnership.set(type, grammarEntry.id);
    }

    // Pre-load: populate grammar state for validation during engine.load()
    if ('preBoot' in grammar && typeof (grammar as BootableGrammar).preBoot === 'function') {
      (grammar as BootableGrammar).preBoot!({
        pieces: parsedBlueprint.pieces,
        flows: parsedBlueprint.flows,
        effects: parsedBlueprint.effects,
      });
    }

    // Collect engine data
    mergedNodes.push(...parsedBlueprint.engine.nodes);
    mergedEdges.push(...parsedBlueprint.engine.edges);

    // Store
    grammarDefs.set(grammarEntry.id, grammar);
    bootDataMap.set(grammarEntry.id, parsedBlueprint);
  }

  // 3. Build merged connection rules
  const mergedValidConnections: [string, string][] = [];
  for (const [, grammar] of grammarDefs) {
    mergedValidConnections.push(...grammar.validConnections);
  }
  for (const cc of app.crossConnections) {
    const fromType = cc.from.split('.')[1];
    const toType = cc.to.split('.')[1];
    mergedValidConnections.push([fromType, toType]);
  }

  // 4. Create combined grammar
  const combinedGrammar = new CombinedGrammar(
    grammarDefs,
    typeOwnership,
    mergedValidConnections,
    app.crossConnections
  );

  // 5. Create engine + register combined grammar
  const engine = new GraphEngine();
  engine.registerGrammar(combinedGrammar);

  // 6. Load merged blueprint
  const loadResult = engine.load({ grammar: 'combined', nodes: mergedNodes, edges: mergedEdges });
  if (!loadResult.success) {
    throw new Error(`Merged blueprint load failed:\n${loadResult.errors.map((e: any) => `  - ${e.message}`).join('\n')}`);
  }

  // 7. Post-load: initialize each grammar via boot protocol
  for (const [grammarId, grammar] of grammarDefs) {
    if ('boot' in grammar && typeof (grammar as BootableGrammar).boot === 'function') {
      const parsedBlueprint = bootDataMap.get(grammarId)!;
      (grammar as BootableGrammar).boot!(
        {
          pieces: parsedBlueprint.pieces,
          flows: parsedBlueprint.flows,
          effects: parsedBlueprint.effects,
        },
        (nodeId: string) => engine.getOutgoing(nodeId)
      );
    }
  }

  // 8. Build data layer map for read() support
  const dataLayerMap = new Map<string, any>();
  for (const [grammarId, grammar] of grammarDefs) {
    if ('dataLayer' in grammar) {
      dataLayerMap.set(grammarId, (grammar as any).dataLayer);
    }
  }

  // 9. Return MultiAppInstance
  return {
    engine,
    grammar: combinedGrammar,

    async inject(pieceId: string, payload: any): Promise<void> {
      await engine.inject(pieceId, payload);
    },

    read(grammarId: string, storeId: string): any[] {
      const dataLayer = dataLayerMap.get(grammarId);
      if (!dataLayer) return [];
      return dataLayer.read(storeId);
    },

    onEvent(listener: (event: RuntimeEvent) => void): () => void {
      return engine.onEvent(listener);
    },

    onGrammarEvent(listener: (event: any) => void): () => void {
      // Collect unsubscribers from all sub-grammars that emit events
      const unsubs: (() => void)[] = [];
      for (const [, grammar] of grammarDefs) {
        if ('onEvent' in grammar && typeof (grammar as any).onEvent === 'function') {
          unsubs.push((grammar as any).onEvent(listener));
        }
      }
      return () => { for (const unsub of unsubs) unsub(); };
    },

    // ── Agent Queryability ──────────────────────────────────

    describe() {
      return engine.describe();
    },

    getEngineLog() {
      return engine.getEventLog();
    },

    clearLogs() {
      engine.clearEventLog();
    },

    async execute(nodeId: string, payload: any) {
      const engineEvents: any[] = [];
      const start = Date.now();

      const unsubEngine = engine.onEvent(e => engineEvents.push(
        { t: Date.now() - start, event: e }
      ));

      try {
        await engine.inject(nodeId, payload);
      } catch {
        // inject may throw — capture in result
      }

      unsubEngine();

      const errors = engineEvents
        .filter(e => e.event.type === 'node-error')
        .map(e => e.event.error);

      return {
        success: errors.length === 0,
        events: engineEvents,
        grammarEvents: [],
        errors,
        duration: Date.now() - start,
      };
    },

    inspect() {
      const grammarSchema = engine.describe();

      // Collect pieces and flows from all grammars that expose them
      const allPieces: any[] = [];
      const allFlows: any[] = [];
      const dataStores: Record<string, any[]> = {};

      for (const [, grammar] of grammarDefs) {
        if ('pieces' in grammar) {
          for (const [, piece] of (grammar as any).pieces) {
            allPieces.push({
              id: piece.id,
              type: piece.type,
              does: piece.does,
              ...piece.properties,
            });
          }
        }
        if ('flows' in grammar) {
          for (const [, flow] of (grammar as any).flows) {
            allFlows.push({
              name: flow.name,
              does: flow.does,
              connectionCount: flow.connections.length,
            });
          }
        }
        if ('dataLayer' in grammar) {
          const snapshot = (grammar as any).dataLayer.snapshot();
          Object.assign(dataStores, snapshot);
        }
      }

      const eventLog = engine.getEventLog();
      const errors = eventLog
        .filter(e => e.event.type === 'node-error')
        .map(e => e.event.error);

      return {
        grammar: grammarSchema,
        pieces: allPieces,
        flows: allFlows,
        dataStores,
        eventLog,
        errors,
      };
    },
  };
}
