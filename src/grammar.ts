// ============================================================
// PI SERVICE GRAMMAR — GrammarDefinition + BootableGrammar
// ============================================================
//
// The graph-facing API for Pi SDK. 4 types, connection rules,
// processors, events. Delegates control operations to PiService.
//
// Also exposes grammar methods for code-facing API (compact,
// setModel, abort, etc.) that don't flow through edges.

import type {
  GrammarDefinition,
  EngineNode,
  EngineEdge,
  ProcessResult,
  ErrorResult,
  ValidationResult,
  ValidationError,
  GrammarBootData,
  BootableGrammar,
} from '@vict/engine';
import type {
  PiChatBootConfig,
  PiChatPiece,
  PiChatFlow,
  PiChatEffect,
  PiChatEvent,
  PiChatProcessorContext,
} from './types.js';
import { validateEdge, validateGraph } from '@vict/grammar';
import { PiService } from './service.js';
import { ChatStore } from './chat-store.js';
import { processChatInput } from './processors/chat-input.js';
import { processAgent } from './processors/agent.js';
import { processChatStore } from './processors/chat-store.js';
import { processSessionControl } from './processors/session-control.js';

// ── Valid connections derived from grammar.yaml ─────────────

const VALID_CONNECTIONS: [string, string][] = [
  ['chat-input', 'agent'],
  ['agent', 'chat-store'],
  ['chat-store', 'session-control'],
  ['chat-store', 'agent'],
  ['session-control', 'agent'],
  ['session-control', 'session-control'],
];

const VALID_TYPES = ['chat-input', 'agent', 'chat-store', 'session-control'];

// ── PiServiceGrammar ────────────────────────────────────────

export class PiServiceGrammar implements BootableGrammar {
  readonly id = 'pi-chat';
  readonly types = VALID_TYPES;
  readonly validConnections = VALID_CONNECTIONS;

  // ── Grammar state (populated during boot) ──
  pieces = new Map<string, PiChatPiece>();
  flows = new Map<string, PiChatFlow>();
  effects = new Map<string, PiChatEffect[]>();

  // ── Sub-systems ──
  readonly piService: PiService;
  dataLayer: ChatStore;
  private getOutgoingFn: (nodeId: string) => EngineEdge[] = () => [];

  // ── Events ──
  private eventListeners: Array<(event: PiChatEvent) => void> = [];

  // ── Execution state ──
  executionFlow: string | null = null;

  constructor(bootConfig: PiChatBootConfig = {}) {
    this.piService = new PiService(bootConfig);
    this.dataLayer = new ChatStore();
  }

  // ── BootableGrammar Lifecycle ─────────────────────────────

  /** Pre-load: populate pieces/flows for validation during engine.load() */
  preBoot(data: GrammarBootData): void {
    for (const piece of (data.pieces ?? [])) {
      this.pieces.set(piece.id, piece);
    }
    for (const flow of (data.flows ?? [])) {
      this.flows.set(flow.name, flow);
    }
  }

  /** Post-load: full initialization with engine edge access */
  async boot(data: GrammarBootData, getOutgoing: (nodeId: string) => EngineEdge[]): Promise<void> {
    // Load blueprint data
    const pieces = data.pieces ?? [];
    const flows = data.flows ?? [];
    const effects = data.effects ?? [];

    this.pieces.clear();
    this.flows.clear();
    this.effects.clear();

    for (const piece of pieces) {
      this.pieces.set(piece.id, piece);
    }
    for (const flow of flows) {
      this.flows.set(flow.name, flow);
    }
    for (const effect of effects) {
      const existing = this.effects.get(effect.on) ?? [];
      existing.push(effect);
      this.effects.set(effect.on, existing);
    }

    // Initialize chat store — one store per chat-store piece
    const chatStoreIds = pieces
      .filter(p => p.type === 'chat-store')
      .map(p => p.id);
    this.dataLayer.init(chatStoreIds);

    // Store edge lookup
    this.getOutgoingFn = getOutgoing;

    // Boot Pi SDK session (graceful degradation in offline mode)
    try {
      await this.piService.boot();

      // Wire event forwarding: Pi SDK events → grammar events
      this.piService.setEventForwarder((sdkEvent) => {
        this.bridgeSdkEvent(sdkEvent);
      });
    } catch (err) {
      // Offline mode: Pi SDK not available. The agent processor will pass through.
      console.warn(`PiService boot failed (offline mode): ${err instanceof Error ? err.message : err}`);
    }
  }

  // ── GrammarDefinition Implementation ──────────────────────

  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult {
    return validateEdge(edge, nodes, (id) => this.pieces.get(id), this.validConnections);
  }

  validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult {
    const base = validateGraph(
      nodes, edges,
      (id) => this.pieces.get(id),
      this.validConnections,
      this.types
    );

    // Language-specific: session-control must have command property
    const extra: ValidationError[] = [];
    for (const node of nodes) {
      const piece = this.pieces.get(node.id);
      if (!piece) continue;
      if (piece.type === 'session-control' && !piece.properties?.command) {
        extra.push({
          message: `session-control piece "${piece.id}" missing required property "command"`,
          nodeId: node.id,
        });
      }
    }

    if (extra.length === 0) return base;

    const realErrors = [...base.errors.filter(e => !e.message.includes('not used')), ...extra];
    const warnings = base.errors.filter(e => e.message.includes('not used'));
    return {
      valid: realErrors.length === 0,
      errors: [...realErrors, ...warnings],
    };
  }

  async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
    const piece = this.pieces.get(node.id);
    if (!piece) {
      // Unknown piece (e.g., added via live editing) — forward to outgoing edges
      const outgoing = this.getOutgoingFn(node.id);
      const targets = outgoing.map(edge => ({ edgeId: edge.id, payload }));
      return { result: payload, targets };
    }

    const ctx: PiChatProcessorContext = {
      pieces: this.pieces,
      flows: this.flows,
      effects: this.effects,
      dataLayer: this.dataLayer,
      piService: this.piService,
      getOutgoing: this.getOutgoingFn,
      emitEvent: (event) => this.emitEvent(event),
      executionFlow: this.executionFlow,
    };

    switch (piece.type) {
      case 'chat-input':      return processChatInput(node, payload, ctx);
      case 'agent':           return processAgent(node, payload, ctx);
      case 'chat-store':      return processChatStore(node, payload, ctx);
      case 'session-control': return processSessionControl(node, payload, ctx);
      default:
        // Unknown type — forward to outgoing edges
        const outgoingDefault = this.getOutgoingFn(node.id);
        return {
          result: payload,
          targets: outgoingDefault.map(edge => ({ edgeId: edge.id, payload })),
        };
    }
  }

  async processError(node: EngineNode, error: any): Promise<ErrorResult> {
    return { action: 'stop' };
  }

  // ── Schema Data (for agent discovery via brief) ──────────

  getSchemaData(): import('@vict/engine').GrammarSchema {
    return {
      id: this.id,
      types: this.types,
      validConnections: this.validConnections,
      typeDefinitions: [
        {
          name: 'chat-input',
          description: 'User message entry point. Receives text, images, and prompt options.',
          connectsTo: ['agent'],
          sideEffects: 'none',
          properties: [
            { name: 'kind', description: 'Input variant', values: ['text', 'image', 'multimodal'] },
            { name: 'expandTemplates', description: 'Whether to expand prompt templates before sending' },
            { name: 'streamingBehavior', description: 'How to handle prompt during active streaming', values: ['steer', 'followUp'] },
            { name: 'source', description: 'Origin metadata for the prompt' },
          ],
          processor: 'chat-input',
        },
        {
          name: 'agent',
          description: 'AI assistant powered by Pi SDK. Processes prompts, streams events in real-time.',
          connectsTo: ['chat-store'],
          sideEffects: 'full',
          requirements: ['pi-sdk'],
          properties: [
            { name: 'model', description: 'Provider/model ID (e.g. anthropic/claude-sonnet-4)' },
            { name: 'thinkingLevel', description: 'Reasoning depth', values: ['off', 'minimal', 'low', 'medium', 'high', 'xhigh'] },
            { name: 'tools', description: 'Tool set to provide', values: ['coding', 'readOnly', 'none'] },
            { name: 'systemPrompt', description: 'Override system prompt' },
            { name: 'cwd', description: 'Working directory for tool resolution' },
            { name: 'scopedModels', description: 'Models available for cycling', type: 'map' },
          ],
          processor: 'agent',
        },
        {
          name: 'chat-store',
          description: 'Persists conversation history and messages.',
          connectsTo: ['session-control', 'agent'],
          sideEffects: 'internal-only',
          properties: [
            { name: 'persist', description: 'Persistence mode', values: ['session', 'local'] },
            { name: 'structure', description: 'Expected data shape (informational)' },
          ],
          processor: 'chat-store',
        },
        {
          name: 'session-control',
          description: 'Imperative session operations — compact, setModel, abort, fork, etc.',
          connectsTo: ['agent', 'session-control'],
          sideEffects: 'internal-only',
          properties: [
            { name: 'command', description: 'Operation to execute', values: ['compact', 'setModel', 'setThinkingLevel', 'abort', 'steer', 'followUp', 'fork', 'branch', 'newSession', 'switchSession', 'navigateTree', 'dispose'] },
            { name: 'model', description: 'Model ID for setModel command' },
            { name: 'thinkingLevel', description: 'Thinking level for setThinkingLevel command', values: ['off', 'minimal', 'low', 'medium', 'high', 'xhigh'] },
            { name: 'threshold', description: 'Percentage threshold for auto-compact (default 80)', type: 'number' },
            { name: 'instructions', description: 'Custom instructions for compaction' },
            { name: 'entryId', description: 'Entry ID for fork/branch/navigateTree' },
          ],
          processor: 'session-control',
        },
      ],
    };
  }

  // ── Events ────────────────────────────────────────────────

  onEvent(listener: (event: PiChatEvent) => void): () => void {
    this.eventListeners.push(listener);
    return () => {
      this.eventListeners = this.eventListeners.filter(l => l !== listener);
    };
  }

  private emitEvent(event: PiChatEvent): void {
    for (const listener of this.eventListeners) {
      listener(event);
    }
  }

  /** Bridge Pi SDK events to PiChat grammar events */
  private bridgeSdkEvent(sdkEvent: any, activePieceId?: string): void {
    const pieceId = activePieceId ?? 'agent';
    let piChatEvent: PiChatEvent | undefined;

    switch (sdkEvent.type) {
      case 'message_update':
        if (sdkEvent.assistantMessageEvent) {
          const inner = sdkEvent.assistantMessageEvent;
          switch (inner.type) {
            case 'text_start':
              piChatEvent = { type: 'text-start', pieceId };
              break;
            case 'text_delta':
              piChatEvent = { type: 'text-delta', pieceId, payload: { delta: inner.delta } };
              break;
            case 'text_end':
              piChatEvent = { type: 'text-end', pieceId };
              break;
            case 'thinking_start':
              piChatEvent = { type: 'thinking-start', pieceId };
              break;
            case 'thinking_delta':
              piChatEvent = { type: 'thinking-delta', pieceId, payload: { delta: inner.delta } };
              break;
            case 'thinking_end':
              piChatEvent = { type: 'thinking-end', pieceId };
              break;
          }
        }
        break;
      case 'message_start':
        piChatEvent = { type: 'message-start', pieceId };
        break;
      case 'message_end':
        piChatEvent = { type: 'message-end', pieceId };
        break;
      case 'tool_execution_start':
        piChatEvent = { type: 'tool-start', pieceId, payload: { toolName: sdkEvent.toolName } };
        break;
      case 'tool_execution_update':
        piChatEvent = { type: 'tool-update', pieceId, payload: sdkEvent };
        break;
      case 'tool_execution_end':
        piChatEvent = { type: 'tool-end', pieceId, payload: { isError: sdkEvent.isError } };
        break;
      case 'agent_start':
        piChatEvent = { type: 'agent-start', pieceId };
        break;
      case 'agent_end':
        piChatEvent = { type: 'agent-end', pieceId, payload: { messages: sdkEvent.messages } };
        break;
      case 'turn_start':
        piChatEvent = { type: 'turn-start', pieceId };
        break;
      case 'turn_end':
        piChatEvent = { type: 'turn-end', pieceId, payload: { message: sdkEvent.message, toolResults: sdkEvent.toolResults } };
        break;
      case 'queue_update':
        piChatEvent = { type: 'queue-update', pieceId, payload: { steering: sdkEvent.steering, followUp: sdkEvent.followUp } };
        break;
      case 'compaction_start':
        piChatEvent = { type: 'compaction-start', pieceId };
        break;
      case 'compaction_end':
        piChatEvent = { type: 'compaction-end', pieceId };
        break;
      case 'auto_retry_start':
        piChatEvent = { type: 'retry-start', pieceId };
        break;
      case 'auto_retry_end':
        piChatEvent = { type: 'retry-end', pieceId };
        break;
    }

    if (piChatEvent) {
      this.emitEvent(piChatEvent);
    }
  }

  // ── Live Edit Sync ─────────────────────────────────────────

  /** Sync pieces with engine nodes after live edits */
  syncPieces(engineNodes: EngineNode[], addedIds: string[], removedIds: string[]): void {
    for (const id of removedIds) {
      this.pieces.delete(id);
    }
    const myTypes = new Set(this.types);
    for (const node of engineNodes) {
      if (addedIds.includes(node.id) && !this.pieces.has(node.id) && myTypes.has(node.type)) {
        this.pieces.set(node.id, {
          id: node.id,
          type: node.type as any,
          does: node.properties?.does ?? `Live-edited ${node.type}`,
          properties: node.properties ?? {},
        });
      }
    }
  }

  // ── Flow Scoping ──────────────────────────────────────────

  setExecutionFlow(flowName: string | null): void {
    this.executionFlow = flowName;
  }

  // ── Grammar Methods (Control Plane) ───────────────────────
  //
  // Code-facing API. Delegates to PiService.
  // Same operations as session-control processor,
  // but callable imperatively instead of through graph edges.

  async steer(text: string) { return this.piService.steer(text); }
  async followUp(text: string) { return this.piService.followUp(text); }
  async abort() { return this.piService.abort(); }

  async setModel(model: any) { return this.piService.setModel(model); }
  setThinkingLevel(level: string) { this.piService.setThinkingLevel(level); }
  async cycleModel() { return this.piService.cycleModel(); }
  cycleThinkingLevel() { return this.piService.cycleThinkingLevel(); }
  get model() { return this.piService.getModel(); }
  get thinkingLevel() { return this.piService.getThinkingLevel(); }
  async getAvailableModels() { return this.piService.getAvailableModels(); }
  findModel(provider: string, id: string) { return this.piService.findModel(provider, id); }

  async compact(customInstructions?: string) { return this.piService.compact(customInstructions); }
  abortCompaction() { this.piService.abortCompaction(); }

  get sessionId() { return this.piService.getSessionId(); }
  get sessionFile() { return this.piService.getSessionFile(); }
  get isStreaming() { return this.piService.isStreaming(); }
  get messages() { return this.piService.getMessages(); }
  get agent() { return this.piService.getAgent(); }

  replaceMessages(messages: any[]) { this.piService.replaceMessages(messages); }
  replaceTools(tools: any[]) { this.piService.replaceTools(tools); }
  async waitForIdle() { return this.piService.waitForIdle(); }

  async navigateTree(targetId: string, options?: any) { return this.piService.navigateTree(targetId, options); }
  getEntries() { return this.piService.getEntries(); }
  getTree() { return this.piService.getTree(); }
  getPath() { return this.piService.getPath(); }
  getLeafEntry() { return this.piService.getLeafEntry(); }
  getEntry(id: string) { return this.piService.getEntry(id); }
  getChildren(id: string) { return this.piService.getChildren(id); }
  getLabel(id: string) { return this.piService.getLabel(id); }
  setLabel(id: string, label: string) { this.piService.setLabel(id, label); }
  branch(entryId: string) { this.piService.branch(entryId); }
  branchWithSummary(id: string, summary: string) { this.piService.branchWithSummary(id, summary); }
  createBranchedSession(leafId: string) { return this.piService.createBranchedSession(leafId); }

  async newSession() { return this.piService.newSession(); }
  async switchSession(path: string) { return this.piService.switchSession(path); }
  async fork(entryId: string, options?: any) { return this.piService.fork(entryId, options); }
  async importFromJsonl() { return this.piService.importFromJsonl(); }

  async listSessions(cwd?: string) { return this.piService.listSessions(cwd); }
  async listAllSessions(cwd?: string) { return this.piService.listAllSessions(cwd); }

  async flushSettings() { return this.piService.flushSettings(); }
  drainSettingsErrors() { return this.piService.drainSettingsErrors(); }

  dispose() { this.piService.dispose(); }
}

// ── Language Factory ──────────────────────────────────────────
// Standard factory for the runtime CLI to construct this grammar.
// Convention: @vict/lang-ai exports createLanguage().

import type { LanguageFactoryConfig, LanguageFactoryResult } from '@vict/grammar';

export async function createLanguage(config: LanguageFactoryConfig): Promise<LanguageFactoryResult> {
  const { parsedBlueprint, offline } = config;

  const grammar = new PiServiceGrammar({ offline: offline ?? false });

  return { grammar, parsedBlueprint };
}
