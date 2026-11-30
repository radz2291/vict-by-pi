// ============================================================
// MUTATION PROCESSOR — Write data to Supabase tables
// ============================================================
//
// Handles insert, update, delete, and upsert operations.
// Strips internal fields (__fanIndex, __fanTotal) from payloads
// before writing. Error routing to error wires.

import type { EngineNode, ProcessResult, Target } from '@vict/engine';
import type { SupabaseContext, MutationResult } from '../types.js';
import { resolveTemplates } from '../resolve-templates.js';

// Internal fields to strip from payloads before writing
const INTERNAL_FIELDS = ['__fanIndex', '__fanTotal', '__fanAs'];

export async function processMutation(
  node: EngineNode,
  payload: any,
  ctx: SupabaseContext
): Promise<ProcessResult> {
  const piece = ctx.pieces.get(node.id);
  if (!piece) {
    return { result: payload, targets: [] };
  }

  const config = piece.properties;

  // Resolve templates
  const table = resolveTemplates(config.table, payload);
  const op = config.op;

  if (!op) {
    const result: MutationResult = { data: null, status: 0, error: 'Missing required property: op' };
    return { result, targets: [] };
  }

  try {
    if (ctx.offline || !ctx.client) {
      return handleOfflineMutation(node.id, op, ctx);
    }

    let query: any;
    const returning = config.returning ?? 'representation';

    switch (op) {
      case 'insert': {
        const cleanPayload = config.fields
          ? applyFieldsFilter(payload, config.fields)
          : stripInternalFields(payload);
        query = ctx.client.from(table).insert(cleanPayload);
        if (returning === 'representation') query = query.select();
        break;
      }
      case 'update': {
        const resolvedFilter = resolveTemplates(config.filter ?? {}, payload);
        const filterValues = extractFilterValues(resolvedFilter);
        const updateFields = config.fields
          ? applyFieldsFilterAndFilter(payload, config.fields, resolvedFilter)
          : stripInternalFieldsAndFilter(payload, resolvedFilter);
        query = ctx.client.from(table).update(updateFields);
        // Apply filter to identify rows
        query = applyFilterMatch(query, filterValues);
        if (returning === 'representation') query = query.select();
        break;
      }
      case 'delete': {
        const resolvedFilter = resolveTemplates(config.filter ?? {}, payload);
        const filterValues = extractFilterValues(resolvedFilter);
        query = ctx.client.from(table).delete();
        query = applyFilterMatch(query, filterValues);
        if (returning === 'representation') query = query.select();
        break;
      }
      case 'upsert': {
        const cleanPayload = stripInternalFields(payload);
        const upsertOptions: any = {};
        if (config.conflict) {
          upsertOptions.onConflict = config.conflict;
        }
        query = ctx.client.from(table).upsert(cleanPayload, upsertOptions);
        if (returning === 'representation') query = query.select();
        break;
      }
      default: {
        const result: MutationResult = { data: null, status: 0, error: `Unknown op: ${op}` };
        return { result, targets: [] };
      }
    }

    const { data, error, status } = await query;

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

    const result: MutationResult = {
      data: data ?? null,
      status: status ?? getDefaultStatus(op),
      ...(error ? { error: error.message } : {}),
    };

    const targets = buildMutationTargets(node.id, result, ctx);
    return { result, targets };

  } catch (err) {
    return handleMutationError(node.id, payload, err, ctx);
  }
}

function stripInternalFields(payload: any): Record<string, any> {
  if (!payload || typeof payload !== 'object') return payload;
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (!INTERNAL_FIELDS.includes(key)) {
      clean[key] = value;
    }
  }
  return clean;
}

function stripInternalFieldsAndFilter(
  payload: any,
  filter: Record<string, any>
): Record<string, any> {
  const clean = stripInternalFields(payload);
  // Also remove filter keys from update data (they're for WHERE, not SET)
  for (const key of Object.keys(filter)) {
    delete clean[key];
  }
  return clean;
}

function applyFieldsFilter(
  payload: any,
  fields: string[]
): Record<string, any> {
  if (!fields || fields.length === 0) return stripInternalFields(payload);
  const clean: Record<string, any> = {};
  for (const field of fields) {
    if (payload[field] !== undefined) {
      clean[field] = payload[field];
    }
  }
  return clean;
}

function applyFieldsFilterAndFilter(
  payload: any,
  fields: string[],
  filter: Record<string, any>
): Record<string, any> {
  // Like applyFieldsFilter, but also removes filter keys from the result
  const filtered = applyFieldsFilter(payload, fields);
  for (const key of Object.keys(filter)) {
    delete filtered[key];
  }
  return filtered;
}

function extractFilterValues(filter: Record<string, any>): Record<string, any> {
  // For simple {col: value} filters, extract the eq values
  // For operator objects {col: {gt: val}}, skip (they're already resolved)
  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(filter)) {
    if (typeof value !== 'object' || value === null) {
      result[key] = value;
    }
  }
  return result;
}

function applyFilterMatch(query: any, filterValues: Record<string, any>): any {
  if (Object.keys(filterValues).length === 0) return query;
  return query.match(filterValues);
}

function getDefaultStatus(op: string): number {
  switch (op) {
    case 'insert': return 201;
    case 'update': return 200;
    case 'delete': return 204;
    case 'upsert': return 201;
    default: return 200;
  }
}

function handleOfflineMutation(
  pieceId: string,
  op: string,
  ctx: SupabaseContext
): ProcessResult {
  const result: MutationResult = { data: null, status: getDefaultStatus(op) };
  const targets = buildMutationTargets(pieceId, result, ctx);
  return { result, targets };
}

function handleMutationError(
  pieceId: string,
  payload: any,
  err: any,
  ctx: SupabaseContext
): ProcessResult {
  const errorMessage = err instanceof Error ? err.message : String(err);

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

  const result: MutationResult = { data: null, status: 0, error: errorMessage };
  const targets = buildMutationTargets(pieceId, result, ctx);
  return { result, targets };
}

function buildMutationTargets(
  pieceId: string,
  result: MutationResult,
  ctx: SupabaseContext
): Target[] {
  const outgoing = ctx.getOutgoing(pieceId);
  return outgoing
    .filter(edge => !(edge.properties?.error === true || edge.properties?.error === 'true'))
    .map(edge => ({ edgeId: edge.id, payload: result }));
}