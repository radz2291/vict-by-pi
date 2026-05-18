// ============================================================
// PI SERVICE — Wraps the Pi SDK session
// ============================================================
//
// Owns: session, auth, models, settings.
// All Pi SDK calls go through here.
// Processors and grammar methods delegate to this class.

import type { PiChatBootConfig, PiPromptOptions, PiPromptResult, PiServiceInterface } from './types.js';

export class PiService implements PiServiceInterface {
  // ── Pi SDK instances (set during boot) ──
  private session: any = null;
  private runtime: any = null;
  private bootConfig: PiChatBootConfig;

  // ── Event forwarding ──
  private eventForwarder: ((event: any) => void) | null = null;
  private unsubscribeSession: (() => void) | null = null;

  constructor(bootConfig: PiChatBootConfig = {}) {
    this.bootConfig = bootConfig;
  }

  // ── Boot ──────────────────────────────────────────────────

  async boot(): Promise<void> {
    const {
      createAgentSession,
      AuthStorage,
      ModelRegistry,
      SessionManager,
      SettingsManager,
      DefaultResourceLoader,
      codingTools,
      readOnlyTools,
    } = await import('@earendil-works/pi-coding-agent');

    const config = this.bootConfig;

    // Auth
    const authStorage = config.authStorage ?? AuthStorage.create();

    // Model registry
    const modelRegistry = config.modelRegistry ?? ModelRegistry.create(authStorage);

    // Settings
    const settingsManager = config.settingsManager ?? SettingsManager.inMemory();

    // Session
    const sessionManager = config.sessionManager ?? SessionManager.inMemory();

    // Tools
    let tools: any[] | undefined;
    if (config.tools) {
      tools = config.tools;
    } else if (config.customTools) {
      const { getModel } = await import('@earendil-works/pi-ai');
      tools = [];
    }

    // Resource loader
    let resourceLoader = config.resourceLoader;
    if (!resourceLoader) {
      const loaderOptions: any = {};

      if (config.cwd) loaderOptions.cwd = config.cwd;
      if (config.agentDir) loaderOptions.agentDir = config.agentDir;
      if (config.settingsManager) loaderOptions.settingsManager = config.settingsManager;

      // Extensions
      if (config.additionalExtensionPaths) {
        loaderOptions.additionalExtensionPaths = config.additionalExtensionPaths;
      }
      if (config.extensionFactories) {
        loaderOptions.extensionFactories = config.extensionFactories;
      }
      if (config.eventBus) {
        loaderOptions.eventBus = config.eventBus;
      }

      // Skills, prompts, context
      if (config.skillsOverride) loaderOptions.skillsOverride = config.skillsOverride;
      if (config.promptsOverride) loaderOptions.promptsOverride = config.promptsOverride;
      if (config.agentsFilesOverride) loaderOptions.agentsFilesOverride = config.agentsFilesOverride;
      if (config.systemPromptOverride) loaderOptions.systemPromptOverride = config.systemPromptOverride;

      resourceLoader = new DefaultResourceLoader(loaderOptions);
      await resourceLoader.reload();
    }

    // Create session
    const sessionOptions: any = {
      sessionManager,
      authStorage,
      modelRegistry,
      settingsManager,
      resourceLoader,
    };

    if (config.model) sessionOptions.model = config.model;
    if (config.thinkingLevel) sessionOptions.thinkingLevel = config.thinkingLevel;
    if (config.scopedModels) sessionOptions.scopedModels = config.scopedModels;
    if (tools) sessionOptions.tools = tools;
    if (config.customTools) sessionOptions.customTools = config.customTools;
    if (config.cwd) sessionOptions.cwd = config.cwd;
    if (config.agentDir) sessionOptions.agentDir = config.agentDir;

    const { session } = await createAgentSession(sessionOptions);
    this.session = session;
  }

  // ── Event Forwarding ──────────────────────────────────────

  /** Set the callback that bridges Pi SDK events → grammar events */
  setEventForwarder(forwarder: (event: any) => void): void {
    this.eventForwarder = forwarder;
    this.startSessionSubscription();
  }

  private startSessionSubscription(): void {
    if (!this.session) return;
    if (this.unsubscribeSession) {
      this.unsubscribeSession();
    }

    this.unsubscribeSession = this.session.subscribe((event: any) => {
      if (this.eventForwarder) {
        this.eventForwarder(event);
      }
    });
  }

  private reSubscribe(): void {
    this.startSessionSubscription();
  }

  // ── Prompting ─────────────────────────────────────────────

  async prompt(text: string, options?: PiPromptOptions): Promise<PiPromptResult> {
    if (!this.session) {
      throw new Error('PiService not booted — call boot() first');
    }

    const promptOptions: any = {};
    if (options?.images) promptOptions.images = options.images;
    if (options?.expandPromptTemplates !== undefined) {
      promptOptions.expandPromptTemplates = options.expandPromptTemplates;
    }
    if (options?.streamingBehavior) {
      promptOptions.streamingBehavior = options.streamingBehavior;
    }
    if (options?.source) promptOptions.source = options.source;

    const newMessages: any[] = [];

    // Collect messages from agent_end event
    const messageCollector = (event: any) => {
      if (event.type === 'agent_end' && event.messages) {
        newMessages.push(...event.messages);
      }
    };

    this.session.subscribe(messageCollector);

    try {
      await this.session.prompt(text, promptOptions);
    } catch (err: any) {
      return {
        text: '',
        messages: newMessages,
        error: err.message ?? String(err),
      };
    }

    // Get the final assistant text from messages
    let assistantText = '';
    const messages = this.session.messages ?? [];
    const lastAssistant = [...messages].reverse().find((m: any) => m.role === 'assistant');
    if (lastAssistant) {
      if (typeof lastAssistant.content === 'string') {
        assistantText = lastAssistant.content;
      } else if (Array.isArray(lastAssistant.content)) {
        const textBlock = lastAssistant.content.find((b: any) => b.type === 'text');
        if (textBlock) assistantText = textBlock.text;
      }
    }

    return {
      text: assistantText,
      messages: newMessages,
    };
  }

  async steer(text: string): Promise<void> {
    if (!this.session) throw new Error('PiService not booted');
    await this.session.steer(text);
  }

  async followUp(text: string): Promise<void> {
    if (!this.session) throw new Error('PiService not booted');
    await this.session.followUp(text);
  }

  async abort(): Promise<void> {
    if (!this.session) throw new Error('PiService not booted');
    await this.session.abort();
  }

  // ── Model & Thinking ──────────────────────────────────────

  async setModel(model: any): Promise<void> {
    if (!this.session) throw new Error('PiService not booted');
    await this.session.setModel(model);
  }

  setThinkingLevel(level: string): void {
    if (!this.session) throw new Error('PiService not booted');
    this.session.setThinkingLevel(level);
  }

  async cycleModel(): Promise<any> {
    if (!this.session) throw new Error('PiService not booted');
    return this.session.cycleModel();
  }

  cycleThinkingLevel(): string | undefined {
    if (!this.session) throw new Error('PiService not booted');
    return this.session.cycleThinkingLevel();
  }

  getModel(): any {
    return this.session?.model;
  }

  getThinkingLevel(): string {
    return this.session?.thinkingLevel ?? 'off';
  }

  async getAvailableModels(): Promise<any[]> {
    const { ModelRegistry } = await import('@earendil-works/pi-coding-agent');
    const registry = this.bootConfig.modelRegistry;
    if (!registry) return [];
    return registry.getAvailable();
  }

  findModel(provider: string, id: string): any {
    const registry = this.bootConfig.modelRegistry;
    if (!registry) return undefined;
    return registry.find(provider, id);
  }

  // ── Compaction ────────────────────────────────────────────

  async compact(customInstructions?: string): Promise<any> {
    if (!this.session) throw new Error('PiService not booted');
    return this.session.compact(customInstructions);
  }

  abortCompaction(): void {
    if (!this.session) throw new Error('PiService not booted');
    this.session.abortCompaction();
  }

  // ── State ─────────────────────────────────────────────────

  getSessionId(): string {
    return this.session?.sessionId ?? '';
  }

  getSessionFile(): string | undefined {
    return this.session?.sessionFile;
  }

  isStreaming(): boolean {
    return this.session?.isStreaming ?? false;
  }

  getMessages(): any[] {
    return this.session?.messages ?? [];
  }

  getAgent(): any {
    return this.session?.agent;
  }

  // ── Message Mutation ──────────────────────────────────────

  replaceMessages(messages: any[]): void {
    if (!this.session) throw new Error('PiService not booted');
    this.session.agent.state.messages = messages;
  }

  replaceTools(tools: any[]): void {
    if (!this.session) throw new Error('PiService not booted');
    this.session.agent.state.tools = tools;
  }

  async waitForIdle(): Promise<void> {
    if (!this.session) throw new Error('PiService not booted');
    await this.session.agent.waitForIdle();
  }

  // ── Conversation Tree ─────────────────────────────────────

  async navigateTree(targetId: string, options?: any): Promise<any> {
    if (!this.session) throw new Error('PiService not booted');
    return this.session.navigateTree(targetId, options);
  }

  getEntries(): any[] {
    // Requires SessionManager with persistence
    const sm = this.bootConfig.sessionManager;
    if (!sm || typeof sm.getEntries !== 'function') return [];
    return sm.getEntries();
  }

  getTree(): any[] {
    const sm = this.bootConfig.sessionManager;
    if (!sm || typeof sm.getTree !== 'function') return [];
    return sm.getTree();
  }

  getPath(): any[] {
    const sm = this.bootConfig.sessionManager;
    if (!sm || typeof sm.getPath !== 'function') return [];
    return sm.getPath();
  }

  getLeafEntry(): any {
    const sm = this.bootConfig.sessionManager;
    if (!sm || typeof sm.getLeafEntry !== 'function') return undefined;
    return sm.getLeafEntry();
  }

  getEntry(id: string): any {
    const sm = this.bootConfig.sessionManager;
    if (!sm || typeof sm.getEntry !== 'function') return undefined;
    return sm.getEntry(id);
  }

  getChildren(id: string): any[] {
    const sm = this.bootConfig.sessionManager;
    if (!sm || typeof sm.getChildren !== 'function') return [];
    return sm.getChildren(id);
  }

  getLabel(id: string): string | undefined {
    const sm = this.bootConfig.sessionManager;
    if (!sm || typeof sm.getLabel !== 'function') return undefined;
    return sm.getLabel(id);
  }

  setLabel(id: string, label: string): void {
    const sm = this.bootConfig.sessionManager;
    if (sm && typeof sm.appendLabelChange === 'function') {
      sm.appendLabelChange(id, label);
    }
  }

  branch(entryId: string): void {
    const sm = this.bootConfig.sessionManager;
    if (sm && typeof sm.branch === 'function') {
      sm.branch(entryId);
    }
  }

  branchWithSummary(id: string, summary: string): void {
    const sm = this.bootConfig.sessionManager;
    if (sm && typeof sm.branchWithSummary === 'function') {
      sm.branchWithSummary(id, summary);
    }
  }

  createBranchedSession(leafId: string): string {
    const sm = this.bootConfig.sessionManager;
    if (sm && typeof sm.createBranchedSession === 'function') {
      return sm.createBranchedSession(leafId);
    }
    return '';
  }

  // ── Session Replacement ───────────────────────────────────

  async newSession(): Promise<void> {
    if (!this.runtime) throw new Error('No runtime available for session replacement');
    await this.runtime.newSession();
    this.session = this.runtime.session;
    this.reSubscribe();
  }

  async switchSession(path: string): Promise<void> {
    if (!this.runtime) throw new Error('No runtime available for session replacement');
    await this.runtime.switchSession(path);
    this.session = this.runtime.session;
    this.reSubscribe();
  }

  async fork(entryId: string, options?: any): Promise<void> {
    if (!this.runtime) throw new Error('No runtime available for session replacement');
    await this.runtime.fork(entryId, options);
    this.session = this.runtime.session;
    this.reSubscribe();
  }

  async importFromJsonl(): Promise<void> {
    if (!this.runtime) throw new Error('No runtime available for session replacement');
    await this.runtime.importFromJsonl();
    this.session = this.runtime.session;
    this.reSubscribe();
  }

  // ── Session Listing ───────────────────────────────────────

  async listSessions(cwd?: string): Promise<any[]> {
    const { SessionManager } = await import('@earendil-works/pi-coding-agent');
    return SessionManager.list(cwd ?? this.bootConfig.cwd ?? process.cwd());
  }

  async listAllSessions(cwd?: string): Promise<any[]> {
    const { SessionManager } = await import('@earendil-works/pi-coding-agent');
    return SessionManager.listAll(cwd ?? this.bootConfig.cwd ?? process.cwd());
  }

  // ── Settings ──────────────────────────────────────────────

  async flushSettings(): Promise<void> {
    const sm = this.bootConfig.settingsManager;
    if (sm && typeof sm.flush === 'function') {
      await sm.flush();
    }
  }

  drainSettingsErrors(): string[] {
    const sm = this.bootConfig.settingsManager;
    if (sm && typeof sm.drainErrors === 'function') {
      return sm.drainErrors();
    }
    return [];
  }

  // ── Lifecycle ─────────────────────────────────────────────

  dispose(): void {
    if (this.unsubscribeSession) {
      this.unsubscribeSession();
      this.unsubscribeSession = null;
    }
    if (this.session) {
      this.session.dispose();
      this.session = null;
    }
  }

  // ── Internal: session subscription ────────────────────────

  subscribe(listener: (event: any) => void): () => void {
    if (!this.session) return () => {};
    return this.session.subscribe(listener);
  }
}
