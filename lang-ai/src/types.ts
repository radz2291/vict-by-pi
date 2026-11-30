// ============================================================
// TYPES — The pi-service vocabulary
// ============================================================
//
// Grammar events, boot config, piece types, processor context.
// All contracts between service, grammar, processors, and consumers.

import type { EngineEdge } from '@vict/engine';
import type { ChatStore } from './chat-store.js';

// ── Grammar Events (Streaming) ──────────────────────────────
//
// 16 event types bridged from Pi SDK.
// These fire during agent processing — the UI layer subscribes.

export type PiChatEventType =
  // Streaming text
  | 'text-start'
  | 'text-delta'
  | 'text-end'
  // Streaming thinking
  | 'thinking-start'
  | 'thinking-delta'
  | 'thinking-end'
  // Message lifecycle
  | 'message-start'
  | 'message-end'
  // Tool execution
  | 'tool-start'
  | 'tool-update'
  | 'tool-end'
  // Lifecycle
  | 'agent-start'
  | 'agent-end'
  | 'turn-start'
  | 'turn-end'
  // Session
  | 'queue-update'
  | 'compaction-start'
  | 'compaction-end'
  | 'retry-start'
  | 'retry-end';

export interface PiChatEvent {
  type: PiChatEventType;
  pieceId: string;
  payload?: any;
  error?: string;
}

// ── Boot Configuration ──────────────────────────────────────
//
// Everything needed to create a Pi SDK session.
// Passed to PiServiceGrammar at construction time.

export interface PiChatBootConfig {
  // ── Core ──
  /** Model to use (e.g. from getModel('anthropic', 'claude-sonnet-4')) */
  model?: any;
  /** Thinking level */
  thinkingLevel?: 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';
  /** Models available for cycling */
  scopedModels?: Array<{ model: any; thinkingLevel: string }>;

  // ── Auth ──
  /** API key storage */
  authStorage?: any;
  /** Model discovery */
  modelRegistry?: any;

  // ── Tools ──
  /** Built-in tool set (coding, readOnly, or specific tools) */
  tools?: any[];
  /** Custom tools defined via defineTool() */
  customTools?: any[];

  // ── Resources ──
  /** Custom resource loader (overrides cwd/agentDir discovery) */
  resourceLoader?: any;
  /** Working directory for tool resolution */
  cwd?: string;
  /** Global config directory */
  agentDir?: string;

  // ── Session ──
  /** Session persistence manager */
  sessionManager?: any;

  // ── Settings ──
  /** Settings manager (compaction, retry, etc.) */
  settingsManager?: any;

  // ── Extensions ──
  /** Additional extension file paths */
  additionalExtensionPaths?: string[];
  /** Inline extension factories */
  extensionFactories?: Array<(pi: any) => void>;
  /** Shared event bus for cross-extension communication */
  eventBus?: any;

  // ── Offline mode ──
  /** Boot without Pi SDK — agent processor passes through without AI calls */
  offline?: boolean;

  // ── Skills, prompts, context ──
  /** Override skills discovery */
  skillsOverride?: (current: any) => any;
  /** Override prompt templates */
  promptsOverride?: (current: any) => any;
  /** Override context files (AGENTS.md) */
  agentsFilesOverride?: (current: any) => any;
  /** Override system prompt */
  systemPromptOverride?: () => string;
}

// ── Piece Types ─────────────────────────────────────────────
//
// Each graph node (piece) in a pi-chat blueprint.

export interface PiChatPiece {
  id: string;
  type: 'chat-input' | 'agent' | 'chat-store' | 'session-control';
  does: string;
  properties: Record<string, any>;
}

export interface PiChatConnection {
  from: string;
  to: string;
  carries: string;
  on?: string;
}

export interface PiChatFlow {
  name: string;
  does: string;
  connections: PiChatConnection[];
}

export interface PiChatEffect {
  on: string;
  type: string;
  handler: string;
  rule: string;
}

// ── Processor Context ───────────────────────────────────────
//
// Passed to every processor. Contains everything a processor
// needs to do its job.

export interface PiChatProcessorContext {
  /** All pieces in this blueprint */
  pieces: Map<string, PiChatPiece>;
  /** All flows in this blueprint */
  flows: Map<string, PiChatFlow>;
  /** Effect configurations */
  effects: Map<string, PiChatEffect[]>;
  /** Data layer for chat-store */
  dataLayer: ChatStore;
  /** Pi SDK service — the session wrapper */
  piService: PiServiceInterface;
  /** Get outgoing edges for a node */
  getOutgoing: (nodeId: string) => EngineEdge[];
  /** Emit a grammar event (streaming) */
  emitEvent: (event: PiChatEvent) => void;
  /** Active execution flow (for scoping) */
  executionFlow: string | null;
}

// ── Pi Service Interface ────────────────────────────────────
//
// What processors see. The service implements this.
// Processors never touch Pi SDK directly — they go through this.

export interface PiServiceInterface {
  // ── Prompting ──
  prompt(text: string, options?: PiPromptOptions): Promise<PiPromptResult>;
  steer(text: string): Promise<void>;
  followUp(text: string): Promise<void>;
  abort(): Promise<void>;

  // ── Model & thinking ──
  setModel(model: any): Promise<void>;
  setThinkingLevel(level: string): void;
  cycleModel(): Promise<any>;
  cycleThinkingLevel(): string | undefined;
  getModel(): any;
  getThinkingLevel(): string;
  getAvailableModels(): Promise<any[]>;
  findModel(provider: string, id: string): any;

  // ── Compaction ──
  compact(customInstructions?: string): Promise<any>;
  abortCompaction(): void;

  // ── State ──
  getSessionId(): string;
  getSessionFile(): string | undefined;
  isStreaming(): boolean;
  getMessages(): any[];
  getAgent(): any;

  // ── Message mutation ──
  replaceMessages(messages: any[]): void;
  replaceTools(tools: any[]): void;
  waitForIdle(): Promise<void>;

  // ── Conversation tree ──
  navigateTree(targetId: string, options?: any): Promise<any>;
  getEntries(): any[];
  getTree(): any[];
  getPath(): any[];
  getLeafEntry(): any;
  getEntry(id: string): any;
  getChildren(id: string): any[];
  getLabel(id: string): string | undefined;
  setLabel(id: string, label: string): void;
  branch(entryId: string): void;
  branchWithSummary(id: string, summary: string): void;
  createBranchedSession(leafId: string): string;

  // ── Session replacement ──
  newSession(): Promise<void>;
  switchSession(path: string): Promise<void>;
  fork(entryId: string, options?: any): Promise<void>;
  importFromJsonl(): Promise<void>;

  // ── Session listing ──
  listSessions(cwd?: string): Promise<any[]>;
  listAllSessions(cwd?: string): Promise<any[]>;

  // ── Settings ──
  flushSettings(): Promise<void>;
  drainSettingsErrors(): string[];

  // ── Lifecycle ──
  dispose(): void;

  // ── Internal: session subscription ──
  subscribe(listener: (event: any) => void): () => void;
}

// ── Prompt Options ──────────────────────────────────────────

export interface PiPromptOptions {
  images?: any[];
  expandPromptTemplates?: boolean;
  streamingBehavior?: 'steer' | 'followUp';
  source?: any;
}

// ── Prompt Result ───────────────────────────────────────────

export interface PiPromptResult {
  /** The assistant's final text response */
  text: string;
  /** All new messages from this exchange */
  messages: any[];
  /** Whether an error occurred */
  error?: string;
}

// ── Parsed Blueprint ────────────────────────────────────────

export interface ParsedPiChatBlueprint {
  /** Engine-loadable data — feeds into engine.load() */
  engine: {
    grammar: string;
    nodes: Array<{ id: string; type: string; properties?: Record<string, any> }>;
    edges: Array<{ id?: string; from: string; to: string; properties?: Record<string, any>; scope?: string }>;
  };

  /** Full piece definitions */
  pieces: PiChatPiece[];

  /** Flow definitions */
  flows: PiChatFlow[];

  /** Effect configurations */
  effects: PiChatEffect[];
}
