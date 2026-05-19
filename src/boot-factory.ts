// ============================================================
// BOOT FACTORY — Constructs pi-service grammar + blueprint for runtime
// ============================================================
//
// Owns pi-service construction: parsing YAML, creating grammar
// with boot config. Returns everything the grammar-agnostic
// runtime needs.
//
// Uses app-flow's parseBlueprint because pi-chat.yaml shares
// the same blueprint format (fusion.pool/flows). Infrastructure
// sharing — same YAML format, different grammar.

import { PiServiceGrammar } from './grammar.js';
import { parseBlueprint } from '@vict/app-flow';
import type { PiChatBootConfig } from './types.js';
import type { ParsedBlueprintData } from '@vict/runtime';

// ── Config ──────────────────────────────────────────────────

export interface PiServiceEntryConfig {
  /** Raw blueprint YAML string (pi-chat.yaml format) */
  blueprintYaml: string;

  /** Pi SDK boot configuration (model, tools, auth, etc.) */
  piServiceConfig?: PiChatBootConfig;

  /** Override the PiService instance (for testing with mocks) */
  piServiceOverrides?: any;
}

export interface PiServiceEntry {
  /** Constructed PiServiceGrammar instance */
  grammar: PiServiceGrammar;

  /** Pre-parsed blueprint data for engine load */
  parsedBlueprint: ParsedBlueprintData;
}

// ── Factory ─────────────────────────────────────────────────

/**
 * Builds everything the runtime needs to boot a pi-service grammar.
 * Call this, then pass the result to runtime.boot().
 */
export function createPiServiceEntry(config: PiServiceEntryConfig): PiServiceEntry {
  // 1. Parse blueprint (shares app-flow's YAML format)
  const parsed = parseBlueprint(config.blueprintYaml);

  // 2. Flatten nested properties (app-flow's parser wraps `properties:` block
  //    as `properties.properties.*`, but pi-service expects `properties.*`)
  const flatPieces = parsed.pieces.map(p => {
    if (p.properties?.properties && typeof p.properties.properties === 'object') {
      return { ...p, properties: { ...p.properties.properties } };
    }
    return p;
  });

  // 3. Create grammar instance with boot config
  const grammarInstance = new PiServiceGrammar(config.piServiceConfig);

  // 3. Apply overrides (for testing with mock PiService)
  if (config.piServiceOverrides) {
    (grammarInstance as any).piService = config.piServiceOverrides;
  }

  return {
    grammar: grammarInstance,
    parsedBlueprint: {
      engine: parsed.engine,
      pieces: flatPieces,
      flows: parsed.flows,
      effects: parsed.effects,
    },
  };
}
