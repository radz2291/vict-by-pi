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

  it('steps reference operator methods', () => {
    const validMethods = [
      'operator.brief', 'operator.addPiece', 'operator.addWire',
      'operator.edit', 'operator.test', 'operator.execute',
      'operator.readState', 'operator.readGraph', 'operator.trace',
      'operator.resumeGate',
      'PRINCIPLES.md', 'build', 'protocol',
      'State preserved', 'No reload',
    ];

    for (const name of names) {
      for (const step of protocols[name]) {
        const referencesMethod = validMethods.some(m => step.includes(m));
        expect(referencesMethod).toBe(true);
      }
    }
  });

  it('build protocol describes incremental construction', () => {
    expect(protocols.build.length).toBeGreaterThanOrEqual(4);
    const hasAddPiece = protocols.build.some(s => s.includes('operator.addPiece'));
    const hasTest = protocols.build.some(s => s.includes('operator.test'));
    const hasExecute = protocols.build.some(s => s.includes('operator.execute'));
    expect(hasAddPiece && hasTest && hasExecute).toBe(true);
  });

  it('debug protocol starts with trace', () => {
    const firstStep = protocols.debug[0]!;
    expect(firstStep).toContain('operator.trace');
  });

  it('iterate protocol mentions state preservation', () => {
    const lastStep = protocols.iterate[protocols.iterate.length - 1]!;
    expect(lastStep.toLowerCase()).toContain('state');
  });
});
