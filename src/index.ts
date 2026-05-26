// ============================================================
// PUBLIC API — @vict/lang-ai
// ============================================================

// ── Grammar ──
export { PiServiceGrammar, createLanguage } from './grammar.js';

// ── Service ──
export { PiService } from './service.js';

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

// ── Validation (from @vict/grammar — session-control check lives in PiServiceGrammar) ──
export { isConnectionValid, validateEdge, validateGraph } from '@vict/grammar';