// ============================================================
// HANDLER REGISTRY — Maps handler names to implementations
// ============================================================

import type { FunctionHandler, EffectHandler, ExternalHandler } from './types.js';

export class HandlerRegistry {
  private handlers = new Map<string, FunctionHandler>();
  private effectHandlers = new Map<string, EffectHandler>();
  private externals = new Map<string, ExternalHandler>();

  /** Register a function handler */
  registerHandler(name: string, handler: FunctionHandler): void {
    this.handlers.set(name, handler);
  }

  /** Register an effect handler */
  registerEffectHandler(name: string, handler: EffectHandler): void {
    this.effectHandlers.set(name, handler);
  }

  /** Register an external handler */
  registerExternal(name: string, handler: ExternalHandler): void {
    this.externals.set(name, handler);
  }

  /** Get a function handler by name */
  getHandler(name: string): FunctionHandler | undefined {
    return this.handlers.get(name);
  }

  /** Get an effect handler by name */
  getEffectHandler(name: string): EffectHandler | undefined {
    return this.effectHandlers.get(name);
  }

  /** Get an external handler by name */
  getExternal(name: string): ExternalHandler | undefined {
    return this.externals.get(name);
  }

  /** Load function handlers from a modules map (path → module) */
  loadHandlersFromModules(modules: Record<string, any>): void {
    for (const [path, mod] of Object.entries(modules)) {
      const name = extractName(path);
      if (mod?.handler) {
        this.registerHandler(name, mod.handler);
      }
    }
  }

  /** Load effect handlers from a modules map */
  loadEffectsFromModules(modules: Record<string, any>): void {
    for (const [path, mod] of Object.entries(modules)) {
      const name = extractName(path);
      if (mod?.handler) {
        this.registerEffectHandler(name, mod.handler);
      }
    }
  }

  /** Load external handlers from a modules map */
  loadExternalsFromModules(modules: Record<string, any>): void {
    for (const [path, mod] of Object.entries(modules)) {
      const name = extractName(path);
      if (mod?.handler && typeof mod.handler === 'object') {
        this.registerExternal(name, mod.handler);
      }
    }
  }

  /** Get all registered handler names */
  getHandlerNames(): string[] {
    return [...this.handlers.keys()];
  }

  /** Get all registered effect handler names */
  getEffectHandlerNames(): string[] {
    return [...this.effectHandlers.keys()];
  }

  /** Get all registered external names */
  getExternalNames(): string[] {
    return [...this.externals.keys()];
  }
}

/** Extract handler name from file path: /src/handlers/create-task.ts → create-task */
function extractName(path: string): string {
  const filename = path.split('/').pop() ?? '';
  return filename.replace(/\.(ts|js)$/, '');
}
