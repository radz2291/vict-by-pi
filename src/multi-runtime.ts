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

import { GraphEngine } from '@ara/engine';
import type { RuntimeEvent, BlueprintDefinition, GrammarDefinition } from '@ara/engine';
import { parseGrammar, parseBlueprint, AppGrammar, HandlerRegistry } from '@ara/grammar';
import type { GrammarData, GrammarEvent } from '@ara/grammar';
import { parseAppYaml } from './app-parser.js';
import { CombinedGrammar } from './combined-grammar.js';
import type { MultiBootConfig, MultiAppInstance } from './types.js';

// ── Parsed Blueprint Data ───────────────────────────────────

export interface ParsedBlueprintData {
  /** Engine-loadable nodes and edges */
  engine: BlueprintDefinition;
  /** Grammar-specific pieces, flows, effects (for grammar.loadBlueprint()) */
  pieces?: any[];
  flows?: any[];
  effects?: any[];
}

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

    // Pre-load pieces for validation during engine.load()
    // For AppGrammar, this populates the piece map so validateEdge can look up types
    if (grammar instanceof AppGrammar) {
      for (const piece of (loadBlueprintData?.pieces ?? [])) {
        grammar.pieces.set(piece.id, piece);
      }
      for (const flow of (loadBlueprintData?.flows ?? [])) {
        grammar.flows.set(flow.name, flow);
      }
    }

    // For custom grammars that have a loadPieces method (e.g., CliGrammar)
    if ('loadPieces' in grammar && typeof (grammar as any).loadPieces === 'function') {
      // Will be called after engine is created (needs getOutgoing)
      // For now, just store the pieces for later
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

  // 7. Post-load: initialize each grammar with engine references
  for (const [grammarId, grammar] of grammarDefs) {
    // AppGrammar: loadBlueprint for data layer, effects, edge lookup
    if (grammar instanceof AppGrammar) {
      const preParsed = config.parsedBlueprints?.[grammarId];
      let loadData: { pieces: any[]; flows: any[]; effects: any[] };

      if (preParsed) {
        loadData = {
          pieces: preParsed.pieces ?? [],
          flows: preParsed.flows ?? [],
          effects: preParsed.effects ?? [],
        };
      } else {
        const blueprintYaml = config.blueprintYamls![grammarId];
        const parsed = parseBlueprint(blueprintYaml);
        loadData = { pieces: parsed.pieces, flows: parsed.flows, effects: parsed.effects };
      }

      grammar.loadBlueprint(loadData, (nodeId: string) => engine.getOutgoing(nodeId));
    }

    // Custom grammars with loadPieces (e.g., CliGrammar)
    if ('loadPieces' in grammar && typeof (grammar as any).loadPieces === 'function') {
      const preParsed = config.parsedBlueprints?.[grammarId];
      if (preParsed?.pieces) {
        (grammar as any).loadPieces(
          preParsed.pieces,
          (nodeId: string) => engine.getOutgoing(nodeId)
        );
      }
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
  };
}
