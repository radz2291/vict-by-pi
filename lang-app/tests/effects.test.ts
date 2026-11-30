import { describe, it, expect } from 'vitest';
import { EffectRunner } from '../src/effects.js';
import { HandlerRegistry } from '../src/handler-registry.js';
import { StateManager } from '../src/state.js';
import type { AppEffect } from '../src/types.js';

// ── Shared effect phases (matches grammar.yaml) ─────────────

const EFFECT_PHASES = new Map([
  ['auth', 'pre'],
  ['validation', 'pre'],
  ['loading', 'wrap'],
  ['caching', 'wrap'],
  ['error', 'post'],
  ['logging', 'post'],
]);

describe('Effects', () => {
  it('groups effects by target piece', () => {
    const reg = new HandlerRegistry();
    const dl = new StateManager() as any;
    const effects: AppEffect[] = [
      { on: 'fn1', type: 'validation', handler: 'v1', rule: 'not empty' },
      { on: 'fn1', type: 'auth', handler: 'a1', rule: 'logged in' },
      { on: 'fn2', type: 'loading', handler: 'l1', rule: 'show spinner' },
    ];
    const runner = new EffectRunner(effects, reg, dl, EFFECT_PHASES);
    expect(runner.getEffects('fn1')).toHaveLength(2);
    expect(runner.getEffects('fn2')).toHaveLength(1);
    expect(runner.getEffects('fn3')).toHaveLength(0);
  });

  it('runs pre-effects using effectPhases (not hardcoded names)', async () => {
    const reg = new HandlerRegistry();
    reg.registerEffectHandler('v1', async (input) => {
      if (!input.text) return { pass: false, error: 'Text required' };
      return { pass: true };
    });
    reg.registerEffectHandler('a1', async () => ({ pass: true }));

    const dl = new StateManager() as any;
    const effects: AppEffect[] = [
      { on: 'fn1', type: 'validation', handler: 'v1', rule: 'not empty' },
      { on: 'fn1', type: 'auth', handler: 'a1', rule: 'logged in' },
    ];
    const runner = new EffectRunner(effects, reg, dl, EFFECT_PHASES);

    // Should fail — no text
    const fail = await runner.runPreEffects('fn1', {});
    expect(fail).not.toBeNull();
    expect(fail!.pass).toBe(false);

    // Should pass — has text
    const pass = await runner.runPreEffects('fn1', { text: 'hello' });
    expect(pass).toBeNull(); // null means all passed
  });

  it('runs custom pre-effects declared in effectPhases', async () => {
    const reg = new HandlerRegistry();
    let rateLimitChecked = false;
    reg.registerEffectHandler('rate-limit', async (input) => {
      rateLimitChecked = true;
      return { pass: true };
    });

    const dl = new StateManager() as any;
    const customPhases = new Map([
      ['rate-limit', 'pre'],  // custom pre-effect not in grammar.yaml
    ]);
    const effects: AppEffect[] = [
      { on: 'fn1', type: 'rate-limit', handler: 'rate-limit', rule: '10 per minute' },
    ];
    const runner = new EffectRunner(effects, reg, dl, customPhases);

    const result = await runner.runPreEffects('fn1', {});
    expect(result).toBeNull(); // passed
    expect(rateLimitChecked).toBe(true);
  });

  it('ignores effects not declared as pre-phase', async () => {
    const reg = new HandlerRegistry();
    let called = false;
    reg.registerEffectHandler('my-effect', async () => {
      called = true;
      return { pass: true };
    });

    const dl = new StateManager() as any;
    // No phase declaration for 'my-effect'
    const runner = new EffectRunner(
      [{ on: 'fn1', type: 'my-effect', handler: 'my-effect', rule: 'test' }],
      reg,
      dl,
      new Map(),  // empty phases — nothing is pre
    );

    const result = await runner.runPreEffects('fn1', {});
    expect(result).toBeNull();
    expect(called).toBe(false);
  });

  it('checks and stores cache', () => {
    const reg = new HandlerRegistry();
    const dl = new StateManager() as any;
    const effects: AppEffect[] = [
      { on: 'fn1', type: 'caching', handler: 'c1', rule: '60' },
    ];
    const runner = new EffectRunner(effects, reg, dl, EFFECT_PHASES);

    expect(runner.checkCache('fn1')).toBeNull();
    runner.storeCache('fn1', { data: 'cached' });
    expect(runner.checkCache('fn1')).toEqual({ data: 'cached' });
  });

  it('detects loading and caching effects', () => {
    const reg = new HandlerRegistry();
    const dl = new StateManager() as any;

    const effects: AppEffect[] = [
      { on: 'fn1', type: 'loading', handler: 'l1', rule: 'show spinner' },
      { on: 'fn2', type: 'caching', handler: 'c1', rule: '300' },
    ];
    const runner = new EffectRunner(effects, reg, dl, EFFECT_PHASES);

    expect(runner.hasLoadingEffect('fn1')).toBe(true);
    expect(runner.hasCachingEffect('fn1')).toBe(false);
    expect(runner.hasLoadingEffect('fn2')).toBe(false);
    expect(runner.hasCachingEffect('fn2')).toBe(true);
  });

  it('runs error effect', async () => {
    const reg = new HandlerRegistry();
    let errorReceived: any = null;
    reg.registerEffectHandler('e1', async (input) => {
      errorReceived = input;
      return { pass: true };
    });

    const dl = new StateManager() as any;
    const effects: AppEffect[] = [
      { on: 'fn1', type: 'error', handler: 'e1', rule: 'handle errors' },
    ];
    const runner = new EffectRunner(effects, reg, dl, EFFECT_PHASES);

    await runner.runErrorEffect('fn1', new Error('boom'));
    expect(errorReceived).not.toBeNull();
    expect(errorReceived.message).toBe('boom');
  });

  it('no effects → pre-effects pass', async () => {
    const reg = new HandlerRegistry();
    const dl = new StateManager() as any;
    const runner = new EffectRunner([], reg, dl, EFFECT_PHASES);
    const result = await runner.runPreEffects('any', {});
    expect(result).toBeNull();
  });

  it('default effectPhases (empty map) → no pre-effects run', async () => {
    const reg = new HandlerRegistry();
    let called = false;
    reg.registerEffectHandler('v1', async () => { called = true; return { pass: true }; });

    const dl = new StateManager() as any;
    // Constructed without effectPhases — defaults to empty map
    const runner = new EffectRunner(
      [{ on: 'fn1', type: 'validation', handler: 'v1', rule: 'test' }],
      reg,
      dl,
    );

    const result = await runner.runPreEffects('fn1', {});
    expect(result).toBeNull();
    expect(called).toBe(false); // validation not in any phase → not run
  });
});
