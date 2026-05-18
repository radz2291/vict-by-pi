// ============================================================
// PUBLIC API — @vict/pi-service
// ============================================================

// ── Grammar ──
export { PiServiceGrammar } from './grammar.js';

// ── Service ──
export { PiService } from './service.js';

// ── Validators ──
export { isConnectionValid, validateEdge, validateGraph } from './validators.js';

// ── Types ──
export type {
  PiChatEventType,
  PiChatEvent,
  PiChatBootConfig,
  PiChatPiece,
  PiChatConnection,
  PiChatFlow,
  PiChatEffect,
  PiChatProcessorContext,
  PiServiceInterface,
  PiPromptOptions,
  PiPromptResult,
  ParsedPiChatBlueprint,
} from './types.js';

// ── Re-exports from app-flow (consumers need these) ──
export { DataLayer } from '@vict/app-flow';
