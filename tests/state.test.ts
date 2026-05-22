import { describe, it, expect } from 'vitest';
import { StateManager } from '../src/state.js';
import type { AppPiece } from '../src/types.js';

function makeDataPieces(): AppPiece[] {
  return [
    { id: 'messages', type: 'store', does: 'Chat messages', properties: { structure: 'messages with sender, text, timestamp' } },
    { id: 'session', type: 'store', does: 'User session', properties: { persist: 'local' } },
    { id: 'not-data', type: 'function', does: 'Not a data piece', properties: {} },
  ];
}

describe('StateManager', () => {
  it('creates stores for Data pieces only', () => {
    const dl = new StateManager();
    dl.init(makeDataPieces());
    expect(dl.getStore('messages')).toBeDefined();
    expect(dl.getStore('session')).toBeDefined();
    expect(dl.getStore('not-data')).toBeUndefined();
  });

  it('reads empty store', () => {
    const dl = new StateManager();
    dl.init(makeDataPieces());
    expect(dl.read('messages')).toEqual([]);
  });

  it('reads non-existent store as empty', () => {
    const dl = new StateManager();
    expect(dl.read('ghost')).toEqual([]);
  });

  it('writes and reads items', () => {
    const dl = new StateManager();
    dl.init(makeDataPieces());
    dl.write('messages', { id: '1', text: 'hello' });
    dl.write('messages', { id: '2', text: 'world' });
    expect(dl.read('messages')).toHaveLength(2);
  });

  it('auto-upserts items with id field', () => {
    const dl = new StateManager();
    dl.init(makeDataPieces());
    dl.write('messages', { id: '1', text: 'hello' });
    dl.write('messages', { id: '1', text: 'updated' });
    expect(dl.read('messages')).toHaveLength(1);
    expect(dl.read('messages')[0].text).toBe('updated');
  });

  it('appends items without id', () => {
    const dl = new StateManager();
    dl.init(makeDataPieces());
    dl.write('messages', { text: 'a' });
    dl.write('messages', { text: 'b' });
    expect(dl.read('messages')).toHaveLength(2);
  });

  it('removes item by id', () => {
    const dl = new StateManager();
    dl.init(makeDataPieces());
    dl.write('messages', { id: '1', text: 'hello' });
    dl.write('messages', { id: '2', text: 'world' });
    dl.remove('messages', '1');
    expect(dl.read('messages')).toHaveLength(1);
    expect(dl.read('messages')[0].id).toBe('2');
  });

  it('clears all items', () => {
    const dl = new StateManager();
    dl.init(makeDataPieces());
    dl.write('messages', { id: '1', text: 'hello' });
    dl.clear('messages');
    expect(dl.read('messages')).toEqual([]);
  });

  it('updates specific fields', () => {
    const dl = new StateManager();
    dl.init(makeDataPieces());
    dl.write('messages', { id: '1', text: 'hello', status: 'sent' });
    dl.update('messages', '1', { status: 'delivered' });
    const item = dl.read('messages')[0];
    expect(item.text).toBe('hello');
    expect(item.status).toBe('delivered');
  });

  it('replaces all data', () => {
    const dl = new StateManager();
    dl.init(makeDataPieces());
    dl.write('messages', { id: 'old', text: 'old' });
    dl.setAll('messages', [{ id: 'new', text: 'new' }]);
    expect(dl.read('messages')).toHaveLength(1);
    expect(dl.read('messages')[0].id).toBe('new');
  });

  it('executes write intents', () => {
    const dl = new StateManager();
    dl.init(makeDataPieces());
    dl.write('messages', { id: '1', text: 'hello' });

    // replace-all
    dl.executeWriteIntent('messages', { intent: 'replace-all', items: [{ id: 'a' }, { id: 'b' }] });
    expect(dl.read('messages')).toHaveLength(2);

    // delete
    dl.executeWriteIntent('messages', { intent: 'delete', id: 'a' });
    expect(dl.read('messages')).toHaveLength(1);

    // update
    dl.executeWriteIntent('messages', { intent: 'update', id: 'b', changes: { text: 'updated' } });
    expect(dl.read('messages')[0].text).toBe('updated');

    // upsert
    dl.executeWriteIntent('messages', { intent: 'upsert', data: { id: 'b', text: 'upserted' } });
    expect(dl.read('messages')[0].text).toBe('upserted');

    // append
    dl.executeWriteIntent('messages', { intent: 'append', data: { id: 'c', text: 'appended' } });
    expect(dl.read('messages')).toHaveLength(2);
  });

  it('snapshot returns all stores', () => {
    const dl = new StateManager();
    dl.init(makeDataPieces());
    dl.write('messages', { id: '1', text: 'hello' });
    const snap = dl.snapshot();
    expect(snap.messages).toHaveLength(1);
    expect(snap.session).toEqual([]);
  });
});
