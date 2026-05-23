// ============================================================
// PLAYBOOK YAML VALIDATION TEST
// ============================================================
//
// Verifies each playbook YAML file:
//   - Parses correctly
//   - Every pattern has: name, when, reasoning, graph, choices
//   - Every graph piece has a valid type
//   - Every graph wire connects types that exist in patterns

import { describe, it, expect } from 'vitest';
import { loadPlaybooks } from '@vict/runtime';
import { resolve, dirname } from 'node:path';

// ── Load playbooks from lang-app ────────────────────────────

const langAppDir = resolve(import.meta.dirname, '../../lang-app');
const store = loadPlaybooks([langAppDir]);

// ── Tests ───────────────────────────────────────────────────

describe('Playbook YAML validation', () => {

  // ── File loading ───────────────────────────────────────────

  it('loads all 8 playbook patterns', () => {
    const names = store.names();
    expect(names.length).toBe(8);
  });

  it('finds all expected patterns', () => {
    const names = store.names();
    expect(names).toContain('search-with-external-api');
    expect(names).toContain('store-then-read');
    expect(names).toContain('passthrough-pipeline');
    expect(names).toContain('send-notification');
    expect(names).toContain('human-approval');
    expect(names).toContain('parallel-processing');
    expect(names).toContain('error-to-external-service');
    expect(names).toContain('error-to-local-store');
  });

  // ── Per-pattern validation ─────────────────────────────────

  describe('each pattern has required fields', () => {
    const names = store.names();

    for (const name of names) {
      describe(name, () => {
        const entry = store.get(name)!;

        it('has a name', () => {
          expect(entry.name).toBe(name);
          expect(entry.name.length).toBeGreaterThan(0);
        });

        it('has tags', () => {
          expect(Array.isArray(entry.tags)).toBe(true);
          expect(entry.tags.length).toBeGreaterThan(0);
        });

        it('has when', () => {
          expect(entry.when).toBeDefined();
          expect(entry.when.length).toBeGreaterThan(0);
        });

        it('has reasoning', () => {
          expect(entry.reasoning).toBeDefined();
          expect(entry.reasoning.length).toBeGreaterThan(0);
        });

        it('has graph with pieces', () => {
          expect(entry.graph).toBeDefined();
          expect(Array.isArray(entry.graph.pieces)).toBe(true);
          expect(entry.graph.pieces.length).toBeGreaterThan(0);
        });

        it('has graph with wires', () => {
          expect(Array.isArray(entry.graph.wires)).toBe(true);
          expect(entry.graph.wires.length).toBeGreaterThan(0);
        });

        it('has choices', () => {
          expect(Array.isArray(entry.choices)).toBe(true);
          expect(entry.choices.length).toBeGreaterThan(0);
        });

        it('has pieces with required fields', () => {
          for (const piece of entry.graph.pieces) {
            expect(piece.id).toBeDefined();
            expect(piece.type).toBeDefined();
            expect(piece.does).toBeDefined();
          }
        });

        it('has wires with from and to', () => {
          for (const wire of entry.graph.wires) {
            expect(wire.from).toBeDefined();
            expect(wire.to).toBeDefined();
          }
        });

        it('all piece types are valid lang-app types', () => {
          const validTypes = ['source', 'function', 'sink', 'store', 'external', 'fan', 'gate', 'join'];
          for (const piece of entry.graph.pieces) {
            expect(validTypes).toContain(piece.type);
          }
        });
      });
    }
  });

  // ── Catalog ────────────────────────────────────────────────

  it('catalog returns lightweight entries', () => {
    const catalog = store.catalog();
    expect(catalog.length).toBe(8);

    for (const entry of catalog) {
      expect(entry.name).toBeDefined();
      expect(entry.tags).toBeDefined();
      expect(entry.when).toBeDefined();
      // Catalog should NOT have graph or reasoning
      expect((entry as any).graph).toBeUndefined();
      expect((entry as any).reasoning).toBeUndefined();
    }
  });

  // ── Variants ───────────────────────────────────────────────

  describe('variants', () => {
    it('search-with-external-api has search-with-local-store variant', () => {
      const entry = store.get('search-with-external-api')!;
      expect(entry.variants.length).toBeGreaterThan(0);
      expect(entry.variants[0].name).toBe('search-with-local-store');
      expect(entry.variants[0].when).toBeDefined();
      expect(entry.variants[0].changes.length).toBeGreaterThan(0);
    });

    it('human-approval has approval-with-timeout and conditional-gate-skip variants', () => {
      const entry = store.get('human-approval')!;
      expect(entry.variants.length).toBe(2);
      const variantNames = entry.variants.map(v => v.name);
      expect(variantNames).toContain('approval-with-timeout');
      expect(variantNames).toContain('conditional-gate-skip');
    });

    it('send-notification has notification-with-error-handling and notification-to-store variants', () => {
      const entry = store.get('send-notification')!;
      expect(entry.variants.length).toBe(2);
      const variantNames = entry.variants.map(v => v.name);
      expect(variantNames).toContain('notification-with-error-handling');
      expect(variantNames).toContain('notification-to-store');
    });

    it('parallel-processing has parallel-with-error-capture variant', () => {
      const entry = store.get('parallel-processing')!;
      expect(entry.variants.length).toBeGreaterThan(0);
      expect(entry.variants[0].name).toBe('parallel-with-error-capture');
    });

    it('variant changes have valid structure', () => {
      for (const name of store.names()) {
        const entry = store.get(name)!;
        for (const variant of entry.variants) {
          for (const change of variant.changes) {
            // Each change is either a remove or an add (or both)
            if (change.remove) {
              expect(change.remove.piece || change.remove.wire).toBeDefined();
            }
            if (change.add) {
              expect(change.add.pieces || change.add.wires).toBeDefined();
            }
          }
        }
      }
    });
  });

  // ── Non-existent playbook ──────────────────────────────────

  it('returns null for non-existent playbook', () => {
    expect(store.get('nonexistent-pattern')).toBeNull();
  });

  // ── Empty directory ────────────────────────────────────────

  it('handles directory without playbooks/', () => {
    const emptyStore = loadPlaybooks(['/tmp/nonexistent']);
    expect(emptyStore.names()).toEqual([]);
    expect(emptyStore.catalog()).toEqual([]);
    expect(emptyStore.get('anything')).toBeNull();
  });
});
