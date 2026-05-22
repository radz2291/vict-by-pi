// ============================================================
// MULTI-BOOT — Boots multi-grammar apps
// ============================================================
//
// One function: bootMulti(config) → MultiAppInstance
// Reads app.yaml, merges pre-built grammars + pre-parsed blueprints,
// runs one engine. Grammar-agnostic.
//
// Uses CombinedValidator, CombinedProcessor, CombinedEditor
// plugged into the engine independently.

import { GraphEngine } from '@vict/engine';
import type { RuntimeEvent, GrammarDefinition, BootableGrammar, EditBatch, EditBatchResult, TestResult } from '@vict/engine';
import { parseAppYaml } from './app-parser.js';
import { CombinedGrammar } from './combined-grammar.js';
import { CombinedValidator } from './combined-validator.js';
import { CombinedProcessor } from './combined-processor.js';
import { CombinedEditor } from './combined-editor.js';
import type { MultiBootConfig, MultiAppInstance, ParsedBlueprintData, ExecutionResult, InspectionResult } from './types.js';

// ── Grammar Entry ───────────────────────────────────────────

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

    // Register type ownership
    for (const type of grammar.types) {
      if (typeOwnership.has(type)) {
        const existingOwner = typeOwnership.get(type);
        throw new Error(`Type conflict: "${type}" defined by both "${existingOwner}" and "${grammarEntry.id}"`);
      }
      typeOwnership.set(type, grammarEntry.id);
    }

    // Pre-load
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

  // 4. Create combined grammar (legacy — used for describe())
  const combinedGrammar = new CombinedGrammar(
    grammarDefs,
    typeOwnership,
    mergedValidConnections,
    app.crossConnections
  );

  // 5. Create engine + plug in separate dispatchers
  const engine = new GraphEngine();
  engine.registerGrammar(combinedGrammar);

  // Also set the separate plugs
  engine.setValidator(new CombinedValidator(grammarDefs, typeOwnership, app.crossConnections));
  engine.setProcessor(new CombinedProcessor(grammarDefs, typeOwnership));
  engine.setEditor(new CombinedEditor());

  // 6. Load merged blueprint
  const loadResult = engine.load({ grammar: 'combined', nodes: mergedNodes, edges: mergedEdges });
  if (!loadResult.success) {
    throw new Error(`Merged blueprint load failed:\n${loadResult.errors.map((e: any) => `  - ${e.message}`).join('\n')}`);
  }

  // 7. Post-load: initialize each grammar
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

  // 8. Build data layer map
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
      const unsubs: (() => void)[] = [];
      for (const [, grammar] of grammarDefs) {
        if ('onEvent' in grammar && typeof (grammar as any).onEvent === 'function') {
          unsubs.push((grammar as any).onEvent(listener));
        }
      }
      return () => { for (const unsub of unsubs) unsub(); };
    },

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
        // inject may throw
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
