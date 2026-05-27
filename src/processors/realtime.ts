// ============================================================
// REALTIME PROCESSOR — Entry point for Supabase change events
// ============================================================
//
// Validates, shapes, and routes incoming realtime events.
// Does NOT manage subscriptions — that's the app's job.
// Supports `edge.properties.on` for event-type filtering.

import type { EngineNode, ProcessResult, Target } from '@vict/engine';
import type { SupabaseContext, RealtimeEvent } from '../types.js';

const VALID_EVENTS = new Set(['INSERT', 'UPDATE', 'DELETE']);

export async function processRealtime(
  node: EngineNode,
  payload: any,
  ctx: SupabaseContext
): Promise<ProcessResult> {
  const piece = ctx.pieces.get(node.id);
  if (!piece) {
    return { result: payload, targets: [] };
  }

  const config = piece.properties;

  // 1. Validate incoming payload has realtime event shape
  if (!payload || typeof payload !== 'object') {
    return { result: payload, targets: [] };
  }

  const eventType = payload.eventType ?? payload.event;
  const tableName = payload.table;
  const schema = payload.schema ?? 'public';

  if (!eventType || !tableName) {
    // Not a valid realtime event — passthrough
    return { result: payload, targets: [] };
  }

  // 2. Filter by piece's event config
  const pieceEventFilter = config.event ?? '*';
  if (pieceEventFilter !== '*' && pieceEventFilter !== eventType) {
    // Event doesn't match filter — skip delivery
    return { result: { event: eventType, table: tableName, schema, skipped: true }, targets: [] };
  }

  // 3. Shape into realtime-event contract
  const realtimeEvent: RealtimeEvent = {
    event: eventType,
    table: tableName,
    schema,
  };

  if (payload.new !== undefined) {
    realtimeEvent.new = payload.new;
  }
  if (payload.old !== undefined) {
    realtimeEvent.old = payload.old;
  }

  // 4. Build targets — filter by edge.properties.on
  const targets = buildRealtimeTargets(node.id, realtimeEvent, ctx);

  return { result: realtimeEvent, targets };
}

function buildRealtimeTargets(
  pieceId: string,
  event: RealtimeEvent,
  ctx: SupabaseContext
): Target[] {
  const outgoing = ctx.getOutgoing(pieceId);
  const targets: Target[] = [];

  for (const edge of outgoing) {
    const onFilter = edge.properties?.on;

    // If edge has "on" property, only deliver when event matches
    if (onFilter && onFilter !== event.event) {
      continue;
    }

    targets.push({ edgeId: edge.id, payload: event });
  }

  return targets;
}