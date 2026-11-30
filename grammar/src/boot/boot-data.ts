// ============================================================
// BOOT DATA — Types for the boot lifecycle
// ============================================================
//
// Shared boot types used by runtime and language modules.
// Lived in @vict/runtime before; now in @vict/grammar so
// language modules don't depend upward.

import type { ParsedBlueprint } from '../types.js';

// ── Boot Data ───────────────────────────────────────────────

export interface BootData {
  pieces?: any[];
  flows?: any[];
  effects?: any[];
}

// ── Parsed Blueprint Data ───────────────────────────────────
//
// The box grammars fill and the runtime passes around.
// This is what ParsedBlueprintData in engine/types.ts wraps.

export interface ParsedBlueprintData {
  /** Engine-loadable nodes and edges */
  engine: {
    grammar: string;
    nodes: import('@vict/engine').NodeDefinition[];
    edges: import('@vict/engine').EdgeDefinition[];
  };
  /** Grammar-specific pieces, flows, effects */
  pieces?: any[];
  flows?: any[];
  effects?: any[];
}
