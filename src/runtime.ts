// ============================================================
// RUNTIME — Boots any Ara app from YAML
// ============================================================
//
// One function: boot(config) → AppInstance
// Reads YAML, wires parser → grammar → engine, returns a running app.
// No defaults. You provide the grammar and the blueprint.

import { GraphEngine } from '@ara/engine';
import type { RuntimeEvent } from '@ara/engine';
import { parseGrammar, parseBlueprint } from '@ara/parser';
import { AppGrammar, HandlerRegistry, DataLayer } from '@ara/grammar';
import type { GrammarData, GrammarEvent } from '@ara/grammar';
import type { BootConfig, AppInstance } from './types.js';

// ── boot() ──────────────────────────────────────────────────

export async function boot(config: BootConfig): Promise<AppInstance> {
  // 1. Parse grammar
  const parsedGrammar = parseGrammar(config.grammarYaml);

  // 2. Parse blueprint
  const parsedBlueprint = parseBlueprint(config.blueprintYaml);

  // 3. Build GrammarData
  const grammarData: GrammarData = {
    id: parsedGrammar.id,
    types: parsedGrammar.types.map(t => t.name),
    validConnections: parsedGrammar.validConnections,
    effectPhases: new Map(parsedGrammar.effectTypes.map(e => [e.name, e.phase])),
  };

  // 4. Create handler registry + register handlers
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

  // 5. Create grammar
  const grammar = new AppGrammar(grammarData, registry);

  // 6. Pre-load pieces for validation during engine.load()
  for (const piece of parsedBlueprint.pieces) {
    grammar.pieces.set(piece.id, piece);
  }
  for (const flow of parsedBlueprint.flows) {
    grammar.flows.set(flow.name, flow);
  }

  // 7. Create engine + register grammar
  const engine = new GraphEngine();
  engine.registerGrammar(grammar);

  // 8. Load blueprint into engine
  const loadResult = engine.load(parsedBlueprint.engine);
  if (!loadResult.success) {
    throw new Error(`Blueprint load failed:\n${loadResult.errors.map(e => `  - ${e.message}`).join('\n')}`);
  }

  // 9. Full grammar load (data layer, effects, edge lookup)
  grammar.loadBlueprint(
    {
      pieces: parsedBlueprint.pieces,
      flows: parsedBlueprint.flows,
      effects: parsedBlueprint.effects,
    },
    (nodeId) => engine.getOutgoing(nodeId)
  );

  // 10. Return AppInstance
  return {
    engine,
    grammar,
    dataLayer: grammar.dataLayer,
    registry,

    async inject(pieceId: string, payload: any): Promise<void> {
      await engine.inject(pieceId, payload);
    },

    read(storeId: string): any[] {
      return grammar.dataLayer.read(storeId);
    },

    onEvent(listener: (event: RuntimeEvent) => void): () => void {
      return engine.onEvent(listener);
    },

    onGrammarEvent(listener: (event: GrammarEvent) => void): () => void {
      return grammar.onEvent(listener);
    },

    setFlow(flowName: string): void {
      grammar.setExecutionFlow(flowName);
    },
  };
}
