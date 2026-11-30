// ============================================================
// CHAT STORE — Message storage, one per chat-store piece
// ============================================================
//
// Simple reactive stores for conversation history.
// Each chat-store piece gets its own store.
// Supports write intents for structured mutations.

// ── Write Intents ───────────────────────────────────────────
//
// Discriminated union for structured store mutations.
// If payload has an `intent` field, it's a write intent.
// Otherwise it's a plain message to append.

export type WriteIntent =
  | { intent: 'replace-all'; items: any[] }
  | { intent: 'delete'; id: string }
  | { intent: 'update'; id: string; changes: Record<string, any> }
  | { intent: 'upsert'; data: any }
  | { intent: 'append'; data: any };

export function parseWriteIntent(payload: any): WriteIntent | null {
  if (!payload || typeof payload !== 'object') return null;

  if (payload.intent) {
    switch (payload.intent) {
      case 'replace-all':
        if (payload.items) return { intent: 'replace-all', items: payload.items };
        break;
      case 'delete':
        if (payload.id) return { intent: 'delete', id: payload.id };
        break;
      case 'update':
        if (payload.id) return { intent: 'update', id: payload.id, changes: payload.changes ?? {} };
        break;
      case 'upsert':
        if (payload.data) return { intent: 'upsert', data: payload.data };
        break;
      case 'append':
        if (payload.data) return { intent: 'append', data: payload.data };
        break;
    }
  }

  return null;
}

// ── Chat Store ──────────────────────────────────────────────

export class ChatStore {
  private stores = new Map<string, any[]>();

  /** Create a store for each chat-store piece ID */
  init(pieceIds: string[]): void {
    for (const id of pieceIds) {
      this.stores.set(id, []);
    }
  }

  /** Read all messages for a store */
  read(pieceId: string): any[] {
    return this.stores.get(pieceId) ?? [];
  }

  /** Write a message (upsert if has id, append otherwise) */
  write(pieceId: string, data: any): void {
    const store = this.stores.get(pieceId);
    if (!store) return;

    if (data && typeof data === 'object' && data.id) {
      const idx = store.findIndex((item: any) => item.id === data.id);
      if (idx !== -1) {
        store[idx] = { ...store[idx], ...data };
        return;
      }
    }
    store.push(data);
  }

  /** Remove a message by id */
  remove(pieceId: string, id: string): void {
    const store = this.stores.get(pieceId);
    if (!store) return;
    const idx = store.findIndex((item: any) => item.id === id);
    if (idx !== -1) store.splice(idx, 1);
  }

  /** Clear all messages in a store */
  clear(pieceId: string): void {
    const store = this.stores.get(pieceId);
    if (store) store.length = 0;
  }

  /** Update specific fields on a message */
  update(pieceId: string, id: string, changes: any): void {
    const store = this.stores.get(pieceId);
    if (!store) return;
    const idx = store.findIndex((item: any) => item.id === id);
    if (idx !== -1) store[idx] = { ...store[idx], ...changes };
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

  /** Debug snapshot of all stores */
  snapshot(): Record<string, any[]> {
    const result: Record<string, any[]> = {};
    for (const [id] of this.stores) {
      result[id] = this.read(id);
    }
    return result;
  }
}
