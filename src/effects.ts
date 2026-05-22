// ============================================================
// EFFECTS SYSTEM — Pre/post/wrap effect execution
// ============================================================

import type { AppEffect, EffectHandler, EffectResult, HandlerRegistry, StateManager } from './types.js';

// ── Cache ───────────────────────────────────────────────────

interface CacheEntry {
  result: any;
  timestamp: number;
  ttl: number;
}

// ── Effect Runner ───────────────────────────────────────────

export class EffectRunner {
  private effects = new Map<string, AppEffect[]>();
  private handlerRegistry: HandlerRegistry;
  private stateManager: StateManager;
  private effectPhases: Map<string, string>;
  private cache = new Map<string, CacheEntry>();

  constructor(
    effects: AppEffect[],
    handlerRegistry: HandlerRegistry,
    stateManager: StateManager,
    effectPhases: Map<string, string> = new Map()
  ) {
    // Group effects by target piece
    for (const effect of effects) {
      if (!this.effects.has(effect.on)) {
        this.effects.set(effect.on, []);
      }
      this.effects.get(effect.on)!.push(effect);
    }

    this.handlerRegistry = handlerRegistry;
    this.stateManager = stateManager;
    this.effectPhases = effectPhases;
  }

  /** Get effects for a piece */
  getEffects(pieceId: string): AppEffect[] {
    return this.effects.get(pieceId) ?? [];
  }

  /** Run pre-effects. Uses effectPhases to determine which types are pre-phase. */
  async runPreEffects(pieceId: string, payload: any): Promise<EffectResult | null> {
    const effects = this.getEffects(pieceId);
    const preEffects = effects.filter(e => this.effectPhases.get(e.type) === 'pre');

    for (const effect of preEffects) {
      const handler = this.handlerRegistry.getEffectHandler(effect.handler);
      if (!handler) continue;

      const result = await handler(payload);
      if (!result.pass) {
        return result;
      }
    }

    return null;
  }

  /** Check cache. Returns cached result or null. */
  checkCache(pieceId: string): any | null {
    const effects = this.getEffects(pieceId);
    const cachingEffect = effects.find(e => e.type === 'caching');
    if (!cachingEffect) return null;

    const cached = this.cache.get(pieceId);
    const ttl = cachingEffect.rule ? parseInt(cachingEffect.rule) : 300; // default 5 min
    if (cached && (Date.now() - cached.timestamp) < ttl * 1000) {
      return cached.result;
    }

    return null;
  }

  /** Store result in cache */
  storeCache(pieceId: string, result: any): void {
    const effects = this.getEffects(pieceId);
    const cachingEffect = effects.find(e => e.type === 'caching');
    if (!cachingEffect) return;

    const ttl = cachingEffect.rule ? parseInt(cachingEffect.rule) : 300;
    this.cache.set(pieceId, { result, timestamp: Date.now(), ttl });
  }

  /** Run error effect */
  async runErrorEffect(pieceId: string, error: any): Promise<void> {
    const effects = this.getEffects(pieceId);
    const errorEffect = effects.find(e => e.type === 'error');
    if (!errorEffect) return;

    const handler = this.handlerRegistry.getEffectHandler(errorEffect.handler);
    if (handler) {
      await handler({ message: error instanceof Error ? error.message : String(error) });
    }
  }

  /** Check if loading effect registered */
  hasLoadingEffect(pieceId: string): boolean {
    return this.getEffects(pieceId).some(e => e.type === 'loading');
  }

  /** Check if caching effect registered */
  hasCachingEffect(pieceId: string): boolean {
    return this.getEffects(pieceId).some(e => e.type === 'caching');
  }

  /** Clear all caches */
  clearCache(): void {
    this.cache.clear();
  }
}
