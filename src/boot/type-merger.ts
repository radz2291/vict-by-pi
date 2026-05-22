// ============================================================
// TYPE MERGER — Merges type inventories for multi-language apps
// ============================================================
//
// Extracted from runtime/multi-runtime.ts. The grammar package
// owns type merging because it owns the type system.

import type { ParsedGrammar, TypeInventory, CrossConnection } from '../types.js';

// ── Merge Result ────────────────────────────────────────────

export interface MergeResult {
  /** Map of type name → owning language ID */
  ownership: Map<string, string>;
  /** All valid connections merged from all languages */
  validConnections: [string, string][];
  /** Type names from all languages */
  allTypes: string[];
  /** Errors encountered during merge */
  errors: string[];
}

// ── mergeTypeInventories ────────────────────────────────────

export function mergeTypeInventories(
  grammars: Map<string, ParsedGrammar>,
  crossConnections: CrossConnection[] = []
): MergeResult {
  const ownership = new Map<string, string>();
  const validConnections: [string, string][] = [];
  const allTypes: string[] = [];
  const errors: string[] = [];

  for (const [grammarId, grammar] of grammars) {
    // Register type ownership (check for conflicts)
    for (const type of grammar.types) {
      if (ownership.has(type.name)) {
        const existingOwner = ownership.get(type.name)!;
        errors.push(`Type conflict: "${type.name}" defined by both "${existingOwner}" and "${grammarId}"`);
      }
      ownership.set(type.name, grammarId);
      allTypes.push(type.name);
    }

    // Merge connections
    validConnections.push(...grammar.validConnections);
  }

  // Add cross-connections
  for (const cc of crossConnections) {
    const fromType = cc.from.split('.')[1];
    const toType = cc.to.split('.')[1];
    validConnections.push([fromType, toType]);
  }

  return {
    ownership,
    validConnections,
    allTypes,
    errors,
  };
}
