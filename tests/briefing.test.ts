// ============================================================
// BRIEFING TEST — brief() merges grammars + live state
// ============================================================

import { describe, it, expect } from 'vitest';
import { brief } from '../src/briefing.js';
import type { ParsedGrammar } from '@vict/grammar';
import type { LiveState } from '../src/types.js';

// ── Fixtures ────────────────────────────────────────────────

const grammarA: ParsedGrammar = {
  id: 'app-flow',
  types: [
    {
      name: 'source',
      description: 'Entry point',
      connectsTo: ['function'],
      properties: [{ name: 'kind', description: 'Source variant' }],
    },
    {
      name: 'function',
      description: 'Workhorse',
      connectsTo: ['sink', 'store'],
      properties: [{ name: 'handler' }],
    },
  ],
  effectTypes: [],
  validConnections: [['source', 'function'], ['function', 'sink'], ['function', 'store']],
  contracts: [
    {
      name: 'error-signal',
      fields: [
        { name: 'pieceId', type: 'string', required: true },
        { name: 'error', type: 'string', required: true },
      ],
    },
  ],
  behaviors: [
    { name: 'map', description: 'Transform fields' },
    { name: 'write', description: 'Write to store' },
  ],
  guide: {
    procedures: {
      'add-handler': {
        steps: ['Create file', 'Export function'],
        pitfalls: ['Filename must match'],
      },
    },
    rules: ['One verb per behavior'],
  },
};

const grammarB: ParsedGrammar = {
  id: 'cli',
  types: [
    {
      name: 'menu',
      description: 'Menu item',
      connectsTo: ['action'],
      properties: [],
    },
    {
      name: 'action',
      description: 'CLI action',
      connectsTo: [],
      properties: [],
    },
  ],
  effectTypes: [],
  validConnections: [['menu', 'action']],
  contracts: [
    {
      name: 'command-input',
      fields: [
        { name: 'command', type: 'string', required: true },
      ],
    },
  ],
  behaviors: [
    { name: 'prompt', description: 'Show prompt' },
  ],
  guide: {
    procedures: {
      'add-menu': {
        steps: ['Add to cli.yaml'],
      },
    },
    rules: ['Keep menus flat'],
  },
};

const liveState: LiveState = {
  pieces: [
    { id: 'msg-input', type: 'source', does: 'Message input' },
    { id: 'save-msg', type: 'function', does: 'Save' },
  ],
  stores: {
    messages: [{ text: 'hello' }],
  },
  events: [
    { t: 0, event: { type: 'node-processed', nodeId: 'msg-input' } },
  ],
};

// ── Tests ───────────────────────────────────────────────────

describe('brief()', () => {
  it('with one grammar → returns that grammar\'s types, contracts, behaviors, guide', () => {
    const result = brief([grammarA]);

    expect(Object.keys(result.types)).toHaveLength(2);
    expect(result.types['source'].description).toBe('Entry point');
    expect(result.types['function'].description).toBe('Workhorse');

    expect(Object.keys(result.contracts)).toHaveLength(1);
    expect(result.contracts['error-signal'].fields).toHaveLength(2);

    expect(Object.keys(result.behaviors)).toHaveLength(2);
    expect(result.behaviors['map'].description).toBe('Transform fields');

    expect(result.guide.procedures).toBeDefined();
    expect(result.guide.procedures!['add-handler'].steps).toHaveLength(2);
    expect(result.guide.rules).toHaveLength(1);
  });

  it('with two grammars → returns merged types, contracts, behaviors, guide', () => {
    const result = brief([grammarA, grammarB]);

    // Types merged
    expect(Object.keys(result.types)).toHaveLength(4);
    expect(result.types['source']).toBeDefined();
    expect(result.types['menu']).toBeDefined();
    expect(result.types['action']).toBeDefined();

    // Contracts merged
    expect(Object.keys(result.contracts)).toHaveLength(2);
    expect(result.contracts['error-signal']).toBeDefined();
    expect(result.contracts['command-input']).toBeDefined();

    // Behaviors merged
    expect(Object.keys(result.behaviors)).toHaveLength(3);
    expect(result.behaviors['map']).toBeDefined();
    expect(result.behaviors['prompt']).toBeDefined();

    // Guide merged
    expect(Object.keys(result.guide.procedures!)).toHaveLength(2);
    expect(result.guide.procedures!['add-handler']).toBeDefined();
    expect(result.guide.procedures!['add-menu']).toBeDefined();
    expect(result.guide.rules).toHaveLength(2);
  });

  it('with live state → includes pieces, stores, events', () => {
    const result = brief([grammarA], liveState);

    expect(result.pieces).toHaveLength(2);
    expect(result.pieces[0].id).toBe('msg-input');

    expect(result.stores['messages']).toHaveLength(1);

    expect(result.events).toHaveLength(1);
    expect(result.events[0].event.type).toBe('node-processed');
  });

  it('without live state → pieces/stores/events are empty', () => {
    const result = brief([grammarA]);

    expect(result.pieces).toEqual([]);
    expect(result.stores).toEqual({});
    expect(result.events).toEqual([]);
  });

  it('connections include all valid connections', () => {
    const result = brief([grammarA]);

    expect(result.connections.length).toBeGreaterThanOrEqual(3);
    expect(result.connections.some(c => c.from === 'source' && c.to === 'function')).toBe(true);
    expect(result.connections.some(c => c.from === 'function' && c.to === 'sink')).toBe(true);
  });

  it('cross-connections are marked', () => {
    const result = brief([grammarA, grammarB], undefined, [
      { from: 'action', to: 'source' },
    ]);

    const crossConn = result.connections.find(c => c.from === 'action' && c.to === 'source');
    expect(crossConn).toBeDefined();
    expect(crossConn!.crossGrammar).toBe(true);
  });

  it('grammar without contracts/behaviors/guide → empty sections', () => {
    const minimal: ParsedGrammar = {
      id: 'minimal',
      types: [],
      effectTypes: [],
      validConnections: [],
    };

    const result = brief([minimal]);

    expect(Object.keys(result.contracts)).toHaveLength(0);
    expect(Object.keys(result.behaviors)).toHaveLength(0);
    expect(result.guide.procedures).toBeUndefined();
    expect(result.guide.rules).toBeUndefined();
  });
});
