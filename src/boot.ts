// ============================================================
// BOOT — Convenience boot for SvelteKit + Vict apps
// ============================================================
//
// One function: bootVict(config) → BootedApp
// Reads app.yaml, grammars config, and layout YAML.
// Boots multi-language app, creates renderer + layout engine
// for the adapter to consume. Records grammar IDs — no
// hardcoded language names.
//
// Grammar-agnostic: grammars is Record<string, GrammarEntry>
// so any combination of languages works.

import { bootMulti } from '@vict/runtime';
import type { MultiAppInstance } from '@vict/runtime';
import type { MultiGrammarEntry } from '@vict/runtime';
import { createLayoutGrammarEntry } from '@vict/lang-space';
import { LayoutEngine } from '@vict/lang-space';
import { Renderer } from '@vict/lang-space';
import type { Screen } from '@vict/lang-space';
import { parseLayoutBlueprint } from '@vict/lang-space';

// ── Types ──────────────────────────────────────────────────

export interface GrammarEntryInput {
  /** Grammar instance implementing GrammarDefinition */
  grammar: import('@vict/engine').GrammarDefinition;
  /** Parsed blueprint data */
  parsedBlueprint: import('@vict/engine').ParsedBlueprintData;
}

export interface BootConfig {
  /** Raw app.yaml string */
  appYaml: string;
  /** Grammar entries: grammar ID → { grammar, parsedBlueprint } */
  grammars: Record<string, GrammarEntryInput>;
  /** Raw layout YAML string */
  layoutYaml: string;
}

export interface BootedApp {
  /** The running multi-grammar app instance */
  app: MultiAppInstance;
  /** Parsed screens from layout YAML */
  screens: Screen[];
  /** Renderer instance (setPieceMap called with app's pieces) */
  renderer: Renderer;
  /** Layout engine for interactive state (collapse, overlays, tabs, variants) */
  engine: LayoutEngine;
  /** Subscribe to store changes. Callback receives merged store snapshot. */
  subscribe: (onUpdate: (stores: Record<string, any[]>) => void) => () => void;
}

// ── bootVict ────────────────────────────────────────────────

export async function bootVict(config: BootConfig): Promise<BootedApp> {
  const { appYaml, grammars, layoutYaml } = config;

  // 1. Parse layout
  const parsedLayout = parseLayoutBlueprint(layoutYaml);
  const screens = parsedLayout.screens;

  // 2. Create layout grammar entry (zero engine nodes, always included)
  const layoutEntry = createLayoutGrammarEntry(layoutYaml);

  // 3. Merge all grammar entries, adding layout automatically
  const allGrammars: Record<string, MultiGrammarEntry> = {
    ...grammars,
    space: {
      grammar: layoutEntry.grammar,
      parsedBlueprint: layoutEntry.parsedBlueprint,
    },
  };

  // 4. Boot multi-language app
  const app = await bootMulti({
    appYaml,
    grammars: allGrammars,
  });

  // 5. Create renderer and set piece map from running app
  const renderer = new Renderer();
  const state = app.inspect();
  renderer.setPieceMap(state.pieces);

  // 6. Create layout engine
  const engine = new LayoutEngine();

  // 7. Build store subscription
  const subscribe = (onUpdate: (stores: Record<string, any[]>) => void): (() => void) => {
    // Merge all grammar store snapshots
    const snapshotStores = () => {
      const stores: Record<string, any[]> = {};
      // inspect() returns dataStores which has data from all grammars
      const state = app.inspect();
      Object.assign(stores, state.dataStores);
      return stores;
    };

    // Subscribe to grammar events for reactive updates
    const unsubGrammar = app.onGrammarEvent((event: any) => {
      if (event.type === 'data-written') {
        onUpdate(snapshotStores());
      }
    });

    // Also emit initial state
    onUpdate(snapshotStores());

    return unsubGrammar;
  };

  return {
    app,
    screens,
    renderer,
    engine,
    subscribe,
  };
}