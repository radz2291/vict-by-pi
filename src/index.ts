// ============================================================
// PUBLIC API — @vict/pi-service
// ============================================================

// ── Grammar ──
export { PiServiceGrammar } from './grammar.js';

// ── Boot Factory ──
export { createPiServiceEntry } from './boot-factory.js';
export type { PiServiceEntryConfig, PiServiceEntry } from './boot-factory.js';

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

// ── Store ──
export { ChatStore, parseWriteIntent } from './chat-store.js';
export type { WriteIntent } from './chat-store.js';

// ── Parser ──
export { parseBlueprint } from './parser.js';
