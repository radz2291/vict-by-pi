import { describe, it, expect } from 'vitest';
import { HandlerRegistry } from '../src/handler-registry.js';
import type { FunctionHandler, EffectHandler, ExternalHandler } from '../src/types.js';

describe('HandlerRegistry', () => {
  it('registers and retrieves function handlers', () => {
    const reg = new HandlerRegistry();
    const handler: FunctionHandler = async (input) => input;
    reg.registerHandler('my-handler', handler);
    expect(reg.getHandler('my-handler')).toBe(handler);
  });

  it('registers and retrieves effect handlers', () => {
    const reg = new HandlerRegistry();
    const handler: EffectHandler = async () => ({ pass: true });
    reg.registerEffectHandler('my-effect', handler);
    expect(reg.getEffectHandler('my-effect')).toBe(handler);
  });

  it('registers and retrieves external handlers', () => {
    const reg = new HandlerRegistry();
    const handler: ExternalHandler = {
      request: async (op, payload) => payload,
    };
    reg.registerExternal('my-external', handler);
    expect(reg.getExternal('my-external')).toBe(handler);
  });

  it('returns undefined for missing handlers', () => {
    const reg = new HandlerRegistry();
    expect(reg.getHandler('ghost')).toBeUndefined();
    expect(reg.getEffectHandler('ghost')).toBeUndefined();
    expect(reg.getExternal('ghost')).toBeUndefined();
  });

  it('loads handlers from modules map', () => {
    const reg = new HandlerRegistry();
    const handler: FunctionHandler = async (input) => input;

    reg.loadHandlersFromModules({
      '/src/handlers/create-task.ts': { handler },
      '/src/handlers/validate.ts': { handler: async (x: any) => x },
    });

    expect(reg.getHandler('create-task')).toBe(handler);
    expect(reg.getHandler('validate')).toBeDefined();
  });

  it('loads external handlers from modules map', () => {
    const reg = new HandlerRegistry();
    const handler: ExternalHandler = { request: async (op, p) => p };

    reg.loadExternalsFromModules({
      '/src/externals/supabase.ts': { handler },
    });

    expect(reg.getExternal('supabase')).toBe(handler);
  });

  it('lists handler names', () => {
    const reg = new HandlerRegistry();
    reg.registerHandler('a', async (x) => x);
    reg.registerHandler('b', async (x) => x);
    expect(reg.getHandlerNames().sort()).toEqual(['a', 'b']);
  });
});
