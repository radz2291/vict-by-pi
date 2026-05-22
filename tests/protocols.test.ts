// ============================================================
// PROTOCOLS TEST — interaction patterns for agents
// ============================================================

import { describe, it, expect } from 'vitest';
import { protocols } from '../src/protocols.js';

describe('protocols', () => {
  const names = ['build', 'debug', 'iterate', 'onboard'] as const;

  it('all four protocols exist', () => {
    for (const name of names) {
      expect(protocols[name]).toBeDefined();
      expect(Array.isArray(protocols[name])).toBe(true);
    }
  });

  it('each protocol has at least 3 steps', () => {
    for (const name of names) {
      expect(protocols[name].length).toBeGreaterThanOrEqual(3);
    }
  });

  it('steps reference valid endpoints', () => {
    const validEndpoints = [
      '/grammar', '/state', '/graph', '/edit', '/test/', '/execute',
      '/check', '/trace/', '/event-log',
      'PRINCIPLES.md', 'grammar.yaml',
      'handler', 'behavior',
      'build', 'protocol',
      'reload', 'Repeat',
    ];

    for (const name of names) {
      for (const step of protocols[name]) {
        const referencesEndpoint = validEndpoints.some(ep => step.includes(ep));
        expect(referencesEndpoint).toBe(true);
      }
    }
  });

  it('build protocol describes incremental construction', () => {
    expect(protocols.build.length).toBeGreaterThanOrEqual(4);
    const hasEdit = protocols.build.some(s => s.includes('/edit'));
    const hasTest = protocols.build.some(s => s.includes('/test'));
    const hasExecute = protocols.build.some(s => s.includes('/execute'));
    expect(hasEdit && hasTest && hasExecute).toBe(true);
  });

  it('debug protocol starts with trace', () => {
    const firstStep = protocols.debug[0]!;
    expect(firstStep).toContain('/trace');
  });

  it('iterate protocol mentions state preservation', () => {
    const lastStep = protocols.iterate[protocols.iterate.length - 1]!;
    expect(lastStep.toLowerCase()).toContain('state');
  });
});
