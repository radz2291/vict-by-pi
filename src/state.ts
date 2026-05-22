// ============================================================
// STATE MANAGER — Reactive stores, one per store piece
// ============================================================

import type { AppPiece, IDataStore, DataStoreFactory, StateManager as StateManagerInterface, WriteIntent } from './types.js';
import { parseWriteIntent } from './types.js';

// ── Memory Data Store ───────────────────────────────────────
//
// Pure in-memory store. Zero framework ties. Default implementation.

export class MemoryDataStore<T> implements IDataStore<T> {
  private value: T;
  private listeners = new Set<(value: T) => void>();

  constructor(initialValue: T) {
    this.value = initialValue;
  }

  get(): T {
    return this.value;
  }

  set(value: T): void {
    this.value = value;
    for (const listener of this.listeners) {
      listener(value);
    }
  }

  update(updater: (current: T) => T): void {
    this.set(updater(this.value));
  }

  subscribe(listener: (value: T) => void): () => void {
    this.listeners.add(listener);
    listener(this.value); // emit current immediately
    return () => { this.listeners.delete(listener); };
  }
}

// ── State Manager ──────────────────────────────────────────────

export class StateManager implements StateManagerInterface {
  private stores = new Map<string, IDataStore<any[]>>();
  private factory: DataStoreFactory;

  constructor(factory?: DataStoreFactory) {
    this.factory = factory ?? ((_id, _persist, initial) => new MemoryDataStore(initial));
  }

  /** Create a store for each store piece */
  init(pieces: AppPiece[]): void {
    for (const piece of pieces) {
      if (piece.type === 'store') {
        const store = this.factory(piece.id, piece.properties?.persist ?? '', []);
        this.stores.set(piece.id, store);
      }
    }
  }

  /** Get a store by piece ID */
  getStore(pieceId: string): IDataStore<any[]> | undefined {
    return this.stores.get(pieceId);
  }

  /** Read current value of a store */
  read(pieceId: string): any[] {
    const store = this.stores.get(pieceId);
    return store ? store.get() : [];
  }

  /** Replace all data */
  setAll(pieceId: string, items: any[]): void {
    const store = this.stores.get(pieceId);
    if (store) store.set(items);
  }

  /** Write an item (auto-upsert for items with id) */
  write(pieceId: string, data: any): void {
    const store = this.stores.get(pieceId);
    if (!store) return;

    store.update(current => {
      if (data && typeof data === 'object' && data.id) {
        const idx = current.findIndex((item: any) => item.id === data.id);
        if (idx !== -1) {
          const updated = [...current];
          updated[idx] = { ...updated[idx], ...data };
          return updated;
        }
      }
      return [...current, data];
    });
  }

  /** Remove an item by id */
  remove(pieceId: string, id: string): void {
    const store = this.stores.get(pieceId);
    if (!store) return;
    store.update(current => current.filter((item: any) => item.id !== id));
  }

  /** Clear all items */
  clear(pieceId: string): void {
    const store = this.stores.get(pieceId);
    if (store) store.set([]);
  }

  /** Update specific fields on an item */
  update(pieceId: string, id: string, changes: any): void {
    const store = this.stores.get(pieceId);
    if (!store) return;
    store.update(current =>
      current.map((item: any) =>
        item.id === id ? { ...item, ...changes } : item
      )
    );
  }

  /** Execute a write intent */
  executeWriteIntent(pieceId: string, intent: WriteIntent): void {
    switch (intent.intent) {
      case 'replace-all':
        this.clear(pieceId);
        for (const item of intent.items) {
          this.write(pieceId, item);
        }
        break;
      case 'delete':
        this.remove(pieceId, intent.id);
        break;
      case 'update':
        this.update(pieceId, intent.id, intent.changes);
        break;
      case 'upsert':
        this.write(pieceId, intent.data);
        break;
      case 'append':
        this.write(pieceId, intent.data);
        break;
    }
  }

  /** Debug snapshot */
  snapshot(): Record<string, any[]> {
    const result: Record<string, any[]> = {};
    for (const [id] of this.stores) {
      result[id] = this.read(id);
    }
    return result;
  }
}
