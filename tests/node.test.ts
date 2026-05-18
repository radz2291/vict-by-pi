import { describe, it, expect } from 'vitest';
import { NodeSystem } from '../src/node.js';

describe('NodeSystem', () => {
  it('creates and reads a node', () => {
    const ns = new NodeSystem();
    const node = ns.create('test-node', 'some-type', { name: 'hello' });
    expect(node.id).toBe('test-node');
    expect(node.type).toBe('some-type');
    expect(node.properties.name).toBe('hello');
    expect(node.children).toEqual([]);
    expect(node.parent).toBeNull();

    const read = ns.read('test-node');
    expect(read).toBe(node);
  });

  it('rejects duplicate IDs', () => {
    const ns = new NodeSystem();
    ns.create('dup', 'type-a');
    expect(() => ns.create('dup', 'type-b')).toThrow('Node already exists: dup');
  });

  it('updates properties (merges)', () => {
    const ns = new NodeSystem();
    ns.create('n1', 't', { a: 1, b: 2 });
    ns.update('n1', { b: 3, c: 4 });
    const node = ns.read('n1')!;
    expect(node.properties).toEqual({ a: 1, b: 3, c: 4 });
  });

  it('throws on update to non-existent node', () => {
    const ns = new NodeSystem();
    expect(() => ns.update('ghost', { x: 1 })).toThrow('Node not found: ghost');
  });

  it('deletes a node', () => {
    const ns = new NodeSystem();
    ns.create('del-me', 't');
    ns.delete('del-me');
    expect(ns.exists('del-me')).toBe(false);
    expect(ns.read('del-me')).toBeUndefined();
  });

  it('deleting a node orphans its children', () => {
    const ns = new NodeSystem();
    ns.create('parent', 't');
    ns.create('child', 't');
    const child = ns.read('child')!;
    child.parent = 'parent';
    ns.read('parent')!.children.push('child');

    ns.delete('parent');
    expect(ns.exists('parent')).toBe(false);
    expect(ns.exists('child')).toBe(true);
    expect(ns.read('child')!.parent).toBeNull();
  });

  it('deleting a node removes it from parent children list', () => {
    const ns = new NodeSystem();
    ns.create('p', 't');
    ns.create('c', 't');
    ns.read('p')!.children.push('c');
    ns.read('c')!.parent = 'p';

    ns.delete('c');
    expect(ns.read('p')!.children).toEqual([]);
  });

  it('lists all nodes', () => {
    const ns = new NodeSystem();
    ns.create('a', 'x');
    ns.create('b', 'y');
    ns.create('c', 'x');
    expect(ns.list()).toHaveLength(3);
  });

  it('filters by type', () => {
    const ns = new NodeSystem();
    ns.create('a', 'x');
    ns.create('b', 'y');
    ns.create('c', 'x');
    expect(ns.list({ type: 'x' })).toHaveLength(2);
  });

  it('filters by parent', () => {
    const ns = new NodeSystem();
    ns.create('root1', 't');
    ns.create('root2', 't');
    ns.create('child', 't');
    ns.read('child')!.parent = 'root1';
    ns.read('root1')!.children.push('child');

    expect(ns.list({ parent: null })).toHaveLength(2);
    expect(ns.list({ parent: 'root1' })).toHaveLength(1);
  });

  it('clear removes all nodes', () => {
    const ns = new NodeSystem();
    ns.create('a', 't');
    ns.create('b', 't');
    ns.clear();
    expect(ns.size).toBe(0);
  });

  it('size returns count', () => {
    const ns = new NodeSystem();
    expect(ns.size).toBe(0);
    ns.create('a', 't');
    expect(ns.size).toBe(1);
    ns.create('b', 't');
    expect(ns.size).toBe(2);
  });
});
