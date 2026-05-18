import { describe, it, expect } from 'vitest';
import { NodeSystem } from '../src/node.js';
import { CompositionSystem } from '../src/composition.js';

describe('CompositionSystem', () => {
  function setup() {
    const ns = new NodeSystem();
    const cs = new CompositionSystem(ns);
    return { ns, cs };
  }

  it('adds a child to a parent', () => {
    const { ns, cs } = setup();
    ns.create('parent', 't');
    ns.create('child', 't');
    cs.addChild('parent', 'child');

    expect(ns.read('parent')!.children).toEqual(['child']);
    expect(ns.read('child')!.parent).toBe('parent');
  });

  it('rejects a node containing itself', () => {
    const { ns, cs } = setup();
    ns.create('self', 't');
    expect(() => cs.addChild('self', 'self')).toThrow('A node cannot contain itself');
  });

  it('rejects cycles', () => {
    const { ns, cs } = setup();
    ns.create('a', 't');
    ns.create('b', 't');
    ns.create('c', 't');

    cs.addChild('a', 'b');
    cs.addChild('b', 'c');

    // c → a would create a cycle
    expect(() => cs.addChild('c', 'a')).toThrow('Cycle detected');
  });

  it('a node can only have one parent', () => {
    const { ns, cs } = setup();
    ns.create('p1', 't');
    ns.create('p2', 't');
    ns.create('child', 't');

    cs.addChild('p1', 'child');
    // Move child to new parent
    cs.addChild('p2', 'child');

    expect(ns.read('p1')!.children).toEqual([]);
    expect(ns.read('p2')!.children).toEqual(['child']);
    expect(ns.read('child')!.parent).toBe('p2');
  });

  it('removes a child from parent', () => {
    const { ns, cs } = setup();
    ns.create('p', 't');
    ns.create('c', 't');
    cs.addChild('p', 'c');
    cs.removeChild('p', 'c');

    expect(ns.read('p')!.children).toEqual([]);
    expect(ns.read('c')!.parent).toBeNull();
  });

  it('getChildren returns direct children', () => {
    const { ns, cs } = setup();
    ns.create('p', 't');
    ns.create('c1', 't');
    ns.create('c2', 't');
    cs.addChild('p', 'c1');
    cs.addChild('p', 'c2');

    const children = cs.getChildren('p');
    expect(children).toHaveLength(2);
    expect(children.map(c => c.id).sort()).toEqual(['c1', 'c2']);
  });

  it('getParent returns parent or null', () => {
    const { ns, cs } = setup();
    ns.create('p', 't');
    ns.create('c', 't');
    cs.addChild('p', 'c');

    expect(cs.getParent('c')!.id).toBe('p');
    expect(cs.getParent('p')).toBeNull();
  });

  it('getDepth returns nesting depth', () => {
    const { ns, cs } = setup();
    ns.create('a', 't');
    ns.create('b', 't');
    ns.create('c', 't');

    cs.addChild('a', 'b');
    cs.addChild('b', 'c');

    expect(cs.getDepth('a')).toBe(0);
    expect(cs.getDepth('b')).toBe(1);
    expect(cs.getDepth('c')).toBe(2);
  });

  it('flatten returns all descendants', () => {
    const { ns, cs } = setup();
    ns.create('root', 't');
    ns.create('a', 't');
    ns.create('b', 't');
    ns.create('c', 't');
    ns.create('d', 't');

    cs.addChild('root', 'a');
    cs.addChild('root', 'b');
    cs.addChild('a', 'c');
    cs.addChild('c', 'd');

    const flat = cs.flatten('root');
    expect(flat.map(n => n.id).sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('isRoot checks if node has no parent', () => {
    const { ns, cs } = setup();
    ns.create('p', 't');
    ns.create('c', 't');
    cs.addChild('p', 'c');

    expect(cs.isRoot('p')).toBe(true);
    expect(cs.isRoot('c')).toBe(false);
  });

  it('nesting 4 levels deep works', () => {
    const { ns, cs } = setup();
    ns.create('l0', 't');
    ns.create('l1', 't');
    ns.create('l2', 't');
    ns.create('l3', 't');

    cs.addChild('l0', 'l1');
    cs.addChild('l1', 'l2');
    cs.addChild('l2', 'l3');

    expect(cs.getDepth('l3')).toBe(3);
    expect(cs.flatten('l0').map(n => n.id)).toEqual(['l1', 'l2', 'l3']);
  });
});
