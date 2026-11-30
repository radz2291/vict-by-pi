// ============================================================
// QUERY PROCESSOR — Read data from Supabase tables
// ============================================================
//
// Builds and executes PostgREST queries with dynamic filters.
// Supports all Supabase filter operators via the filter object.
// Template resolution for dynamic {{payload.field}} values.

import type { EngineNode, ProcessResult, Target } from '@vict/engine';
import type { SupabaseContext, QueryResult } from '../types.js';
import { resolveTemplates } from '../resolve-templates.js';

// Map of operator keys in filter objects → Supabase method names
const FILTER_OPERATORS: Record<string, string> = {
  gt: 'gt',
  gte: 'gte',
  lt: 'lt',
  lte: 'lte',
  neq: 'neq',
  like: 'like',
  ilike: 'ilike',
  is: 'is',
  in: 'in',
  contains: 'contains',
  containedBy: 'containedBy',
  overlaps: 'overlaps',
  textSearch: 'textSearch',
  fts: 'textSearch',
  rangeGt: 'rangeGt',
  rangeGte: 'rangeGte',
  rangeLt: 'rangeLt',
  rangeLte: 'rangeLte',
  rangeAdjacent: 'rangeAdjacent',
};

export async function processQuery(
  node: EngineNode,
  payload: any,
  ctx: SupabaseContext
): Promise<ProcessResult> {
  const piece = ctx.pieces.get(node.id);
  if (!piece) {
    return { result: payload, targets: [] };
  }

  const config = piece.properties;

  // Resolve templates in config values
  const table = resolveTemplates(config.table, payload);
  const selectColumns = config.select ?? '*';

  try {
    if (ctx.offline || !ctx.client) {
      return handleOfflineQuery(node.id, table, ctx);
    }

    // Build query — request exact count so .count is populated
    let query = ctx.client.from(table).select(selectColumns, { count: 'exact' });

    // Apply filters
    if (config.filter && typeof config.filter === 'object') {
      const resolvedFilter = resolveTemplates(config.filter, payload);
      query = applyFilters(query, resolvedFilter);
    }

    // Apply order
    if (config.order) {
      const orderSpecs = String(config.order).split(',');
      for (const spec of orderSpecs) {
        const parts = spec.trim().split('.');
        const column = parts[0];
        const ascending = parts[1] !== 'desc';
        const nullsFirst = parts.includes('nullsfirst');
        query = query.order(column, { ascending, nullsFirst });
      }
    }

    // Apply limit
    if (config.limit !== undefined) {
      query = query.limit(Number(config.limit));
    }

    // Apply offset (via .range())
    if (config.offset !== undefined) {
      const offset = Number(config.offset);
      const limit = config.limit !== undefined ? Number(config.limit) : 1000;
      query = query.range(offset, offset + limit - 1);
    }

    // Apply single
    if (config.single) {
      query = query.maybeSingle();
    }

    // Execute
    const { data, error, count } = await query;

    // If Supabase returned an error, check for error wires
    if (error) {
      const outgoing = ctx.getOutgoing(node.id);
      const errorWires = outgoing.filter(
        e => e.properties?.error === true || e.properties?.error === 'true'
      );

      if (errorWires.length > 0) {
        const errorSignal = {
          pieceId: node.id,
          error: error.message,
          payload,
          timestamp: new Date().toISOString(),
        };
        return {
          result: errorSignal,
          targets: errorWires.map(w => ({ edgeId: w.id, payload: errorSignal })),
        };
      }
    }

    const result: QueryResult = {
      data: data ?? [],
      count: count ?? 0,
      ...(error ? { error: error.message } : {}),
    };

    const targets = buildQueryTargets(node.id, result, ctx);
    return { result, targets };

  } catch (err) {
    return handleQueryError(node.id, payload, err, ctx);
  }
}

/**
 * Apply filter object to a Supabase query builder.
 *
 * Filter format:
 *   { column: "value" }                    → .eq(column, value)
 *   { column: { gt: value } }              → .gt(column, value)
 *   { column: { not: { op, val } } }       → .not(column, op, val)
 */
function applyFilters(query: any, filter: Record<string, any>): any {
  for (const [column, value] of Object.entries(filter)) {
    if (value === null || value === undefined) continue;

    if (typeof value === 'object' && !Array.isArray(value)) {
      // Check for operator object { gt: val, ... }
      if (value.not && typeof value.not === 'object') {
        // Negation: { not: { op: "is", val: null } }
        query = query.not(column, value.not.op, value.not.val);
      } else {
        // Apply each operator in the object
        for (const [op, opVal] of Object.entries(value)) {
          if (op === 'not') continue; // handled above
          const method = FILTER_OPERATORS[op];
          if (method) {
            query = query[method](column, opVal);
          }
        }
      }
    } else {
      // Simple value → .eq()
      query = query.eq(column, value);
    }
  }
  return query;
}

function handleOfflineQuery(
  pieceId: string,
  table: string,
  ctx: SupabaseContext
): ProcessResult {
  const result: QueryResult = { data: [], count: 0 };
  const targets = buildQueryTargets(pieceId, result, ctx);
  return { result, targets };
}

function handleQueryError(
  pieceId: string,
  payload: any,
  err: any,
  ctx: SupabaseContext
): ProcessResult {
  const errorMessage = err instanceof Error ? err.message : String(err);

  // Check for error wires
  const outgoing = ctx.getOutgoing(pieceId);
  const errorWires = outgoing.filter(
    e => e.properties?.error === true || e.properties?.error === 'true'
  );

  if (errorWires.length > 0) {
    const errorSignal = {
      pieceId,
      error: errorMessage,
      payload,
      timestamp: new Date().toISOString(),
    };
    return {
      result: errorSignal,
      targets: errorWires.map(w => ({ edgeId: w.id, payload: errorSignal })),
    };
  }

  // No error wire — return error in contract shape, continue delivery
  const result: QueryResult = { data: null, count: 0, error: errorMessage };
  const targets = buildQueryTargets(pieceId, result, ctx);
  return { result, targets };
}

function buildQueryTargets(
  pieceId: string,
  result: QueryResult,
  ctx: SupabaseContext
): Target[] {
  const outgoing = ctx.getOutgoing(pieceId);

  return outgoing
    .filter(edge => !(edge.properties?.error === true || edge.properties?.error === 'true'))
    .map(edge => ({ edgeId: edge.id, payload: result }));
}