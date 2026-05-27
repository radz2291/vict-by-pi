// ============================================================
// AUTH-HOOK PROCESSOR — Entry point for Supabase Auth events
// ============================================================
//
// Validates, shapes, and routes incoming auth lifecycle events.
// Does NOT listen for events — app forwards them here.
// Supports `edge.properties.on` for event-type filtering.

import type { EngineNode, ProcessResult, Target } from '@vict/engine';
import type { SupabaseContext, AuthEvent } from '../types.js';

const VALID_AUTH_EVENTS = new Set([
  'INITIAL_SESSION',
  'SIGNED_IN',
  'SIGNED_OUT',
  'PASSWORD_RECOVERY',
  'TOKEN_REFRESHED',
  'USER_UPDATED',
  'MFA_CHALLENGE_VERIFIED',
]);

export async function processAuthHook(
  node: EngineNode,
  payload: any,
  ctx: SupabaseContext
): Promise<ProcessResult> {
  const piece = ctx.pieces.get(node.id);
  if (!piece) {
    return { result: payload, targets: [] };
  }

  const config = piece.properties;

  // 1. Validate incoming payload has auth event shape
  if (!payload || typeof payload !== 'object') {
    return { result: payload, targets: [] };
  }

  const eventType = payload.event;
  if (!eventType || !VALID_AUTH_EVENTS.has(eventType)) {
    // Not a valid auth event — passthrough
    return { result: payload, targets: [] };
  }

  // 2. Filter by piece's event config
  const pieceEventFilter = config.event ?? '*';
  if (pieceEventFilter !== '*' && pieceEventFilter !== eventType) {
    return { result: { event: eventType, user: null, skipped: true }, targets: [] };
  }

  // 3. Shape into auth-event contract
  const authEvent: AuthEvent = {
    event: eventType,
    user: payload.user ?? null,
    session: payload.session ?? undefined,
  };

  // 4. Build targets — filter by edge.properties.on
  const targets = buildAuthTargets(node.id, authEvent, ctx);

  return { result: authEvent, targets };
}

function buildAuthTargets(
  pieceId: string,
  event: AuthEvent,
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