// ============================================================
// BOOT — bootVict() helper for SvelteKit apps
// ============================================================
//
// One function that does everything a SvelteKit app needs:
//   1. Creates grammar entries for each language
//   2. Calls bootMulti() with all grammars + app.yaml
//   3. Parses layout YAML → screens
//   4. Creates Renderer + LayoutEngine
//   5. Wires onGrammarEvent('data-written') → store subscription
//   6. Returns everything the app needs
//
// The grammars config is Record<string, ...> — no hardcoded
// language names. Any combination works.

import { bootMulti } from '@vict/runtime';
import type { MultiAppInstance } from '@vict/runtime';
import { Renderer, LayoutEngine } from '@vict/lang-space';
import { createLayoutGrammarEntry } from '@vict/lang-space';
import { createAppGrammarEntry } from '@vict/lang-app';
import type { Screen } from '@vict/lang-space';
import type { GrammarEntry } from '@vict/runtime';

// ── Config ─────────────────────────────────────────────────

export interface GrammarConfig {
  /** Raw grammar.yaml string */
  grammarYaml: string;
  /** Raw blueprint.yaml string */
  blueprintYaml: string;
  /** Optional handler modules (path → module) from import.meta.glob */
  handlers?: Record<string, any>;
}

export interface BootConfig {
  /** Raw app.yaml string */
  appYaml: string;
  /** Grammar ID → config */
  grammars: Record<string, GrammarConfig>;
  /** Raw layout.yaml string */
  layoutYaml: string;
}

// ── Result ─────────────────────────────────────────────────

export interface BootedApp {
  /** The running multi-grammar app instance */
  app: MultiAppInstance;
  /** Parsed screen definitions */
  screens: Screen[];
  /** Renderer for building renderable/resolved trees */
  renderer: Renderer;
  /** Layout engine for interactive state */
  engine: LayoutEngine;
  /** Subscribe to store data changes */
  subscribe: (onUpdate: (stores: Record<string, any[]>) => void) => void;
}

// ── bootVict() ─────────────────────────────────────────────

export async function bootVict(config: BootConfig): Promise<BootedApp> {
  const { appYaml, grammars, layoutYaml } = config;

  // 1. Parse layout YAML → screens
  const layoutEntry = createLayoutGrammarEntry(layoutYaml);
  const screens = layoutEntry.screens;

  // 2. Create grammar entries for each language
  const grammarEntries: Record<string, GrammarEntry> = {};

  // Layout grammar entry (zero engine nodes/edges)
  grammarEntries['layout'] = {
    grammar: layoutEntry.grammar,
    parsedBlueprint: layoutEntry.parsedBlueprint,
  };

  // App grammar entries
  for (const [id, grammarConfig] of Object.entries(grammars)) {
    const entry = createAppGrammarEntry({
      grammarYaml: grammarConfig.grammarYaml,
      blueprintYaml: grammarConfig.blueprintYaml,
      handlerModules: grammarConfig.handlers,
    });
    grammarEntries[id] = {
      grammar: entry.grammar,
      parsedBlueprint: entry.parsedBlueprint,
    };
  }

  // 3. Boot multi-grammar app
  const app = await bootMulti({
    appYaml,
    grammars: grammarEntries,
  });

  // 4. Create Renderer + LayoutEngine
  const renderer = new Renderer();
  const engine = new LayoutEngine();

  // Set piece map on renderer from app pieces
  const inspectResult = app.inspect();
  renderer.setPieceMap(inspectResult.pieces);

  // 5. Store subscription via grammar events
  const stores: Record<string, any[]> = { ...inspectResult.dataStores };

  function subscribe(onUpdate: (stores: Record<string, any[]>) => void): void {
    app.onGrammarEvent((event: any) => {
      if (event.type === 'data-written' && event.pieceId) {
        // Read updated data from the app's state manager
        try {
          const updated = app.inspect().dataStores;
          Object.assign(stores, updated);
        } catch {
          // If inspect fails, use the event payload
          stores[event.pieceId] = event.payload ?? [];
        }
        onUpdate({ ...stores });
      }
    });

    // Also emit initial state
    onUpdate({ ...stores });
  }

  return {
    app,
    screens,
    renderer,
    engine,
    subscribe,
  };
}
