// ============================================================
// VALIDATOR TESTS — Structural + reference validation
// ============================================================

import { describe, it, expect } from 'vitest';
import { validateLayoutBlueprint } from '../src/validators.js';
import type { Screen, LayoutContainer, LayoutArea, LayoutOverlay } from '../src/types.js';

describe('validateLayoutBlueprint', () => {

  // ── Valid cases ────────────────────────────────────────────

  it('accepts a valid blueprint with all references intact', () => {
    const screens: Screen[] = [
      {
        id: 'main',
        does: 'Main screen',
        root: {
          direction: 'row',
          children: [
            { name: 'content', items: [{ kind: 'output', id: 'main-output' }] },
          ],
        },
        overlays: [
          { id: 'sidebar', anchor: 'left', items: [{ kind: 'output', id: 'sidebar-output' }] },
        ],
      },
    ];

    const piecePool = new Map<string, any>([
      ['main-output', { id: 'main-output', type: 'output' }],
      ['sidebar-output', { id: 'sidebar-output', type: 'output' }],
    ]);

    const result = validateLayoutBlueprint(screens, piecePool);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('accepts a screen without overlays', () => {
    const screens: Screen[] = [
      {
        id: 'simple',
        does: 'Simple',
        root: {
          direction: 'column',
          children: [
            { name: 'top', height: 56 },
            { name: 'body', flex: 1, scroll: true },
          ],
        },
        overlays: [],
      },
    ];

    const result = validateLayoutBlueprint(screens);
    expect(result.valid).toBe(true);
  });

  // ── Duplicate IDs ──────────────────────────────────────────

  it('rejects duplicate screen IDs', () => {
    const screens: Screen[] = [
      {
        id: 'main',
        does: 'First',
        root: { direction: 'column', children: [{ name: 'a' }] },
        overlays: [],
      },
      {
        id: 'main',
        does: 'Second',
        root: { direction: 'row', children: [{ name: 'b' }] },
        overlays: [],
      },
    ];

    const result = validateLayoutBlueprint(screens);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.message.includes('Duplicate screen ID'))).toBe(true);
  });

  it('rejects duplicate overlay IDs within a screen', () => {
    const screens: Screen[] = [
      {
        id: 'main',
        does: 'Main',
        root: { direction: 'column', children: [{ name: 'content' }] },
        overlays: [
          { id: 'panel', anchor: 'left' as const },
          { id: 'panel', anchor: 'right' as const },
        ],
      },
    ];

    const result = validateLayoutBlueprint(screens);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.message.includes('Duplicate overlay ID'))).toBe(true);
  });

  it('rejects duplicate area names within a screen', () => {
    const screens: Screen[] = [
      {
        id: 'main',
        does: 'Main',
        root: {
          direction: 'row',
          children: [
            { name: 'content', flex: 1 },
            { name: 'content', width: 300 },
          ],
        },
        overlays: [],
      },
    ];

    const result = validateLayoutBlueprint(screens);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.message.includes('Duplicate area name'))).toBe(true);
  });

  // ── Container invariants ───────────────────────────────────

  it('rejects container with active variant that does not exist', () => {
    const screens: Screen[] = [
      {
        id: 'main',
        does: 'Main',
        root: {
          direction: 'row',
          active: 'missing',
          variants: {
            expanded: [{ name: 'full' }],
            compact: [{ name: 'mini' }],
          },
        } as any,
        overlays: [],
      },
    ];

    const result = validateLayoutBlueprint(screens);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.message.includes('active variant') && e.message.includes('missing'))).toBe(true);
  });

  it('accepts container with valid variants and active key', () => {
    const screens: Screen[] = [
      {
        id: 'main',
        does: 'Main',
        root: {
          direction: 'row',
          active: 'expanded',
          variants: {
            expanded: [{ name: 'full', flex: 1 }],
            compact: [{ name: 'mini', width: 60 }],
          },
        },
        overlays: [],
      },
    ];

    const result = validateLayoutBlueprint(screens);
    expect(result.valid).toBe(true);
  });

  // ── Piece references ────────────────────────────────────────

  it('rejects output reference to non-existent piece ID', () => {
    const screens: Screen[] = [
      {
        id: 'main',
        does: 'Main',
        root: {
          direction: 'column',
          children: [
            { name: 'content', items: [{ kind: 'output', id: 'missing-piece' }] },
          ],
        },
        overlays: [],
      },
    ];

    const piecePool = new Map<string, any>([
      ['other-piece', { id: 'other-piece' }],
    ]);

    const result = validateLayoutBlueprint(screens, piecePool);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.message.includes('missing-piece') && e.message.includes('not exist'))).toBe(true);
  });

  it('rejects contains-inputs reference to non-existent piece', () => {
    const screens: Screen[] = [
      {
        id: 'main',
        does: 'Main',
        root: {
          direction: 'column',
          children: [
            { name: 'content', items: [{ kind: 'output', id: 'valid-output', containsInputs: ['bad-input'] }] },
          ],
        },
        overlays: [],
      },
    ];

    const piecePool = new Map<string, any>([
      ['valid-output', { id: 'valid-output' }],
    ]);

    const result = validateLayoutBlueprint(screens, piecePool);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.message.includes('bad-input') && e.message.includes('contains-inputs'))).toBe(true);
  });

  it('rejects item-actions reference to non-existent piece', () => {
    const screens: Screen[] = [
      {
        id: 'main',
        does: 'Main',
        root: {
          direction: 'column',
          children: [
            { name: 'content', items: [{ kind: 'output', id: 'valid-output', itemActions: ['bad-action'] }] },
          ],
        },
        overlays: [],
      },
    ];

    const piecePool = new Map<string, any>([
      ['valid-output', { id: 'valid-output' }],
    ]);

    const result = validateLayoutBlueprint(screens, piecePool);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.message.includes('bad-action') && e.message.includes('item-actions'))).toBe(true);
  });

  it('rejects item-tap reference to non-existent piece', () => {
    const screens: Screen[] = [
      {
        id: 'main',
        does: 'Main',
        root: {
          direction: 'column',
          children: [
            { name: 'content', items: [{ kind: 'output', id: 'valid-output', itemTap: 'bad-tap' }] },
          ],
        },
        overlays: [],
      },
    ];

    const piecePool = new Map<string, any>([
      ['valid-output', { id: 'valid-output' }],
    ]);

    const result = validateLayoutBlueprint(screens, piecePool);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.message.includes('bad-tap') && e.message.includes('item-tap'))).toBe(true);
  });

  // ── Overlay trigger references ─────────────────────────────

  it('rejects overlay trigger referencing non-existent overlay', () => {
    const screens: Screen[] = [
      {
        id: 'main',
        does: 'Main',
        root: {
          direction: 'column',
          children: [
            { name: 'content', items: [{ kind: 'overlay-trigger', overlay: 'nonexistent' }] },
          ],
        },
        overlays: [],
      },
    ];

    const result = validateLayoutBlueprint(screens);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.message.includes('nonexistent') && e.message.includes('not defined'))).toBe(true);
  });

  it('accepts overlay trigger referencing valid overlay on same screen', () => {
    const screens: Screen[] = [
      {
        id: 'main',
        does: 'Main',
        root: {
          direction: 'column',
          children: [
            { name: 'content', items: [{ kind: 'overlay-trigger', overlay: 'sidebar' }] },
          ],
        },
        overlays: [
          { id: 'sidebar', anchor: 'left' as const },
        ],
      },
    ];

    const result = validateLayoutBlueprint(screens);
    expect(result.valid).toBe(true);
  });

  // ── Tabs ────────────────────────────────────────────────────

  it('allows tabs with labels', () => {
    const screens: Screen[] = [
      {
        id: 'main',
        does: 'Main',
        root: {
          direction: 'column',
          children: [
            {
              name: 'workspace',
              tabs: [
                { label: 'Chat', items: [{ kind: 'output', id: 'chat-view' }] },
                { label: 'Research', items: [{ kind: 'output', id: 'research-view' }] },
              ],
            },
          ],
        },
        overlays: [],
      },
    ];

    const piecePool = new Map<string, any>([
      ['chat-view', { id: 'chat-view' }],
      ['research-view', { id: 'research-view' }],
    ]);

    const result = validateLayoutBlueprint(screens, piecePool);
    expect(result.valid).toBe(true);
  });
});