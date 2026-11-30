// ============================================================
// PARAM RESOLVER — Resolves piece params with data references
// ============================================================

import type { AppPiece, StateManager } from './types.js';

/**
 * Resolve a piece's params against the data layer and flow config.
 *
 * Resolution order (later wins):
 *   1. Piece-level params (from piece.properties.params)
 *   2. Flow config (flow-level overrides for this piece)
 *
 * Values can be:
 *   - Literal: "screen"
 *   - Data reference: "{{storeId.field}}" → resolved at execution time
 *   - Any type: boolean, number, string, object
 */
export function resolvePieceParams(
  piece: AppPiece,
  stateManager: StateManager,
  flowConfig?: Record<string, Record<string, any>>
): Record<string, any> {
  const resolved: Record<string, any> = {};

  // 1. Start with piece params (from properties map)
  const pieceParams = piece.properties?.params;
  if (pieceParams && typeof pieceParams === 'object') {
    for (const [key, value] of Object.entries(pieceParams)) {
      resolved[key] = resolveValue(value, stateManager);
    }
  }

  // 2. Override with flow config
  if (flowConfig && flowConfig[piece.id]) {
    for (const [key, value] of Object.entries(flowConfig[piece.id])) {
      resolved[key] = resolveValue(value, stateManager);
    }
  }

  return resolved;
}

/**
 * Resolve a single value. Supports literals and {{storeId.field}} references.
 */
export function resolveValue(value: any, stateManager: StateManager): any {
  if (typeof value !== 'string') return value;

  const match = value.match(/^\{\{(.+)\}\}$/);
  if (match) {
    return resolveDataPath(match[1], stateManager);
  }

  return value;
}

/**
 * Resolve a "storeId.field" or "storeId" path against the data layer.
 */
function resolveDataPath(path: string, stateManager: StateManager): any {
  const parts = path.split('.');
  const storeId = parts[0];

  const items = stateManager.read(storeId);
  if (!items || items.length === 0) return undefined;

  const item = items[0];

  if (parts.length === 1) {
    return item;
  }

  let value: any = item;
  for (let i = 1; i < parts.length; i++) {
    if (value == null || typeof value !== 'object') return undefined;
    value = value[parts[i]];
  }
  return value;
}
