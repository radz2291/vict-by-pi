import { describe, it, expect } from 'vitest';
import { NodeSystem } from '../src/node.js';
import { EdgeSystem } from '../src/edge.js';

describe('EdgeSystem', () => {
  function setup() {
    const ns = new NodeSystem();
    ns.create('a', 'type-a');
    ns.create('b', 'type-b');
    ns.create('c', 'type-c');
    const es = new EdgeSystem(ns);
    return { ns, es };
  }

  it('creates and reads an edge', () => {
    const { es } = setup();
    const edge = es.create('e1', 'a', 'b', { carries: 'data' }, 'flow-1');
    expect(edge.id).toBe('e1');
    expect(edge.from).toBe('a');
    expect(edge.to).toBe('b');
    expect(edge.properties.carries).toBe('data');
    expect(edge.scope).toBe('flow-1');
  });

  it('rejects duplicate edge IDs', () => {
    const { es } = setup();
    es.create('e1', 'a', 'b');
    expect(() => es.create('e1', 'b', 'c')).toThrow('Edge already exists: e1');
  });

  it('rejects edge to non-existent source node', () => {
    const { es } = setup();
    expect(() => es.create('e1', 'ghost', 'b')).toThrow('Edge source node not found: ghost');
  });

  it('rejects edge to non-existent target node', () => {
    const { es } = setup();
    expect(() => es.create('e1', 'a', 'ghost')).toThrow('Edge target node not found: ghost');
  });

  it('allows multiple edges between same nodes', () => {
    const { es } = setup();
    es.create('e1', 'a', 'b');
    es.create('e2', 'a', 'b');
    expect(es.size).toBe(2);
  });

  it('updates edge properties', () => {
    const { es } = setup();
    es.create('e1', 'a', 'b', { x: 1 });
    es.update('e1', { y: 2 });
    expect(es.read('e1')!.properties).toEqual({ x: 1, y: 2 });
  });

  it('deletes an edge', () => {
    const { es } = setup();
    es.create('e1', 'a', 'b');
    es.delete('e1');
    expect(es.read('e1')).toBeUndefined();
    expect(es.size).toBe(0);
  });

  it('outgoing returns edges leaving a node', () => {
    const { es } = setup();
    es.create('e1', 'a', 'b');
    es.create('e2', 'a', 'c');
    es.create('e3', 'b', 'c');

    const out = es.getOutgoing('a');
    expect(out).toHaveLength(2);
    expect(out.map(e => e.id).sort()).toEqual(['e1', 'e2']);
  });

  it('incoming returns edges arriving at a node', () => {
    const { es } = setup();
    es.create('e1', 'a', 'c');
    es.create('e2', 'b', 'c');

    const in_ = es.getIncoming('c');
    expect(in_).toHaveLength(2);
    expect(in_.map(e => e.id).sort()).toEqual(['e1', 'e2']);
  });

  it('lists edges with filters', () => {
    const { es } = setup();
    es.create('e1', 'a', 'b', {}, 'flow-1');
    es.create('e2', 'a', 'c', {}, 'flow-2');
    es.create('e3', 'b', 'c', {}, 'flow-1');

    expect(es.list({ from: 'a' })).toHaveLength(2);
    expect(es.list({ to: 'c' })).toHaveLength(2);
    expect(es.list({ scope: 'flow-1' })).toHaveLength(2);
  });

  it('deletes all edges for a node', () => {
    const { es } = setup();
    es.create('e1', 'a', 'b');
    es.create('e2', 'b', 'a');
    es.create('e3', 'b', 'c');

    es.deleteAllForNode('b');
    expect(es.size).toBe(0);
  });

  it('clear removes all edges', () => {
    const { es } = setup();
    es.create('e1', 'a', 'b');
    es.create('e2', 'b', 'c');
    es.clear();
    expect(es.size).toBe(0);
  });

  it('index is maintained after deletion', () => {
    const { es } = setup();
    es.create('e1', 'a', 'b');
    es.create('e2', 'a', 'c');
    es.delete('e1');

    expect(es.getOutgoing('a')).toHaveLength(1);
    expect(es.getOutgoing('a')[0].id).toBe('e2');
  });
});
