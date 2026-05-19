// ============================================================
// MULTI-RUNTIME — Boots multi-grammar apps
// ============================================================
//
// One function: bootMulti(config) → AppInstance
// Reads app.yaml, parses all grammars and blueprints,
// merges into one combined grammar, boots one engine.
//
// Supports both AppGrammar (from grammar YAML) and custom
// GrammarDefinition instances (e.g., CliGrammar).

import { GraphEngine } from '@vict/engine';
import type { RuntimeEvent, BlueprintDefinition, GrammarDefinition, GrammarBootData, BootableGrammar } from '@vict/engine';
import { parseGrammar, parseBlueprint, AppGrammar, HandlerRegistry } from '@vict/app-flow';
import type { GrammarData, GrammarEvent } from '@vict/app-flow';
import { parseAppYaml } from './app-parser.js';
import { CombinedGrammar } from './combined-grammar.js';
import type { MultiBootConfig, MultiAppInstance, ParsedBlueprintData } from './types.js';

// ── bootMulti() ─────────────────────────────────────────────

export async function bootMulti(config: MultiBootConfig): Promise<MultiAppInstance> {
  // 1. Parse app.yaml
  const app = parseAppYaml(config.appYaml);

  // 2. Parse each grammar + blueprint
  const grammarDefs = new Map<string, GrammarDefinition>();
  const typeOwnership = new Map<string, string>();
  const mergedNodes: any[] = [];
  const mergedEdges: any[] = [];
  const dataLayerMap = new Map<string, any>();
  const grammarEventMap = new Map<string, any>();

  for (const grammarEntry of app.grammars) {
    const grammarYaml = config.grammarYamls[grammarEntry.id];
    if (!grammarYaml) {
      throw new Error(`Missing grammar YAML for "${grammarEntry.id}"`);
    }

    // Parse grammar definition from YAML
    const parsedGrammar = parseGrammar(grammarYaml);
    const grammarData: GrammarData = {
      id: parsedGrammar.id,
      types: parsedGrammar.types.map(t => t.name),
      validConnections: parsedGrammar.validConnections,
      effectPhases: new Map(parsedGrammar.effectTypes.map(e => [e.name, e.phase])),
    };

    // Register type ownership (check for conflicts)
    for (const type of grammarData.types) {
      if (typeOwnership.has(type)) {
        const existingOwner = typeOwnership.get(type);
        throw new Error(`Type conflict: "${type}" defined by both "${existingOwner}" and "${grammarEntry.id}"`);
      }
      typeOwnership.set(type, grammarEntry.id);
    }

    // Determine the grammar instance: custom or default AppGrammar
    const customInstance = config.grammarInstances?.[grammarEntry.id];
    let grammar: GrammarDefinition;

    if (customInstance) {
      // Use custom grammar instance (e.g., CliGrammar)
      grammar = customInstance;
    } else {
      // Create AppGrammar with handler registry
      const registry = new HandlerRegistry();
      if (config.handlers) {
        for (const [name, handler] of Object.entries(config.handlers)) {
          registry.registerHandler(name, handler);
        }
      }
      if (config.effectHandlers) {
        for (const [name, handler] of Object.entries(config.effectHandlers)) {
          registry.registerEffectHandler(name, handler);
        }
      }
      if (config.externals) {
        for (const [name, handler] of Object.entries(config.externals)) {
          registry.registerExternal(name, handler);
        }
      }
      grammar = new AppGrammar(grammarData, registry);
    }

    // Find blueprint for this grammar
    const blueprintEntry = app.blueprints.find(bp => bp.grammar === grammarEntry.id);
    if (!blueprintEntry) {
      throw new Error(`No blueprint declared for grammar "${grammarEntry.id}"`);
    }

    // Parse blueprint
    let engineData: BlueprintDefinition;
    let loadBlueprintData: { pieces: any[]; flows: any[]; effects: any[] } | undefined;

    const preParsed = config.parsedBlueprints?.[grammarEntry.id];
    if (preParsed) {
      engineData = preParsed.engine;
      loadBlueprintData = {
        pieces: preParsed.pieces ?? [],
        flows: preParsed.flows ?? [],
        effects: preParsed.effects ?? [],
      };
    } else {
      const blueprintYaml = config.blueprintYamls?.[grammarEntry.id];
      if (!blueprintYaml) {
        throw new Error(`Missing blueprint for "${grammarEntry.id}" — provide either blueprintYamls or parsedBlueprints`);
      }
      const parsed = parseBlueprint(blueprintYaml);
      engineData = parsed.engine;
      loadBlueprintData = {
        pieces: parsed.pieces,
        flows: parsed.flows,
        effects: parsed.effects,
      };
    }

    // Pre-load: populate grammar state for validation during engine.load()
    if ('preBoot' in grammar) {
      (grammar as BootableGrammar).preBoot!(loadBlueprintData!);
    }

    // Collect engine data
    mergedNodes.push(...engineData.nodes);
    mergedEdges.push(...engineData.edges);

    // Store
    grammarDefs.set(grammarEntry.id, grammar);
    if (grammar instanceof AppGrammar) {
      dataLayerMap.set(grammarEntry.id, grammar.dataLayer);
      grammarEventMap.set(grammarEntry.id, grammar);
    }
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
      const preParsed = config.parsedBlueprints?.[grammarId];
      let bootData: GrammarBootData;

      if (preParsed) {
        bootData = { pieces: preParsed.pieces, flows: preParsed.flows, effects: preParsed.effects };
      } else {
        const blueprintYaml = config.blueprintYamls![grammarId];
        const parsed = parseBlueprint(blueprintYaml);
        bootData = { pieces: parsed.pieces, flows: parsed.flows, effects: parsed.effects };
      }

      (grammar as BootableGrammar).boot!(bootData, (nodeId: string) => engine.getOutgoing(nodeId));
    }
  }

  // 8. Return MultiAppInstance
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

    onGrammarEvent(grammarId: string, listener: (event: GrammarEvent) => void): () => void {
      const grammar = grammarEventMap.get(grammarId);
      if (!grammar || !(grammar instanceof AppGrammar)) return () => {};
      return grammar.onEvent(listener);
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

    check(blueprintYaml: string) {
      const parsed = parseBlueprint(blueprintYaml);
      return engine.check(parsed.engine);
    },

    async execute(nodeId: string, payload: any) {
      const { LoggedEvent } = await import('@vict/engine');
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

      // Collect pieces and flows from all AppGrammar instances
      const allPieces: any[] = [];
      const allFlows: any[] = [];
      const dataStores: Record<string, any[]> = {};

      for (const [id, grammar] of grammarEventMap) {
        if (grammar instanceof AppGrammar) {
          for (const [, piece] of grammar.pieces) {
            allPieces.push({
              id: piece.id,
              type: piece.type,
              does: piece.does,
              ...piece.properties,
            });
          }
          for (const [, flow] of grammar.flows) {
            allFlows.push({
              name: flow.name,
              does: flow.does,
              connectionCount: flow.connections.length,
            });
          }
          // Merge data stores
          const snapshot = grammar.dataLayer.snapshot();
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
