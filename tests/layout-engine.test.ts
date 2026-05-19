// ============================================================
// LAYOUT ENGINE TESTS — Interactive state management
// ============================================================

import { describe, it, expect, vi } from 'vitest';
import { LayoutEngine } from '../src/layout-engine.js';

describe('LayoutEngine', () => {

  // ── Variants ───────────────────────────────────────────────

  it('switches variant — active variant changes, listener fires', () => {
    const engine = new LayoutEngine();
    const listener = vi.fn();
    engine.onChange(listener);

    expect(engine.getActiveVariant('screen-1')).toBeUndefined();

    engine.switchVariant('screen-1', 'expanded');
    expect(engine.getActiveVariant('screen-1')).toBe('expanded');
    expect(listener).toHaveBeenCalledTimes(1);

    engine.switchVariant('screen-1', 'compact');
    expect(engine.getActiveVariant('screen-1')).toBe('compact');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  // ── Overlays ──────────────────────────────────────────────

  it('toggles overlay — open/close state toggles', () => {
    const engine = new LayoutEngine();
    const listener = vi.fn();
    engine.onChange(listener);

    expect(engine.isOverlayOpen('sidebar')).toBe(false);

    const result1 = engine.toggleOverlay('sidebar');
    expect(result1).toBe(true);  // now open
    expect(engine.isOverlayOpen('sidebar')).toBe(true);

    const result2 = engine.toggleOverlay('sidebar');
    expect(result2).toBe(false); // now closed
    expect(engine.isOverlayOpen('sidebar')).toBe(false);

    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('opens and closes overlays explicitly', () => {
    const engine = new LayoutEngine();
    const listener = vi.fn();
    engine.onChange(listener);

    engine.openOverlay('sidebar');
    expect(engine.isOverlayOpen('sidebar')).toBe(true);

    engine.openOverlay('modal');
    expect(engine.isOverlayOpen('modal')).toBe(true);
    expect(engine.isOverlayOpen('sidebar')).toBe(true);

    engine.closeOverlay('sidebar');
    expect(engine.isOverlayOpen('sidebar')).toBe(false);
    expect(engine.isOverlayOpen('modal')).toBe(true);

    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('closes all overlays', () => {
    const engine = new LayoutEngine();

    engine.openOverlay('a');
    engine.openOverlay('b');
    engine.openOverlay('c');

    engine.closeAllOverlays();

    expect(engine.isOverlayOpen('a')).toBe(false);
    expect(engine.isOverlayOpen('b')).toBe(false);
    expect(engine.isOverlayOpen('c')).toBe(false);
  });

  // ── Collapse ──────────────────────────────────────────────

  it('toggles collapse — area collapses/expands', () => {
    const engine = new LayoutEngine();
    const listener = vi.fn();
    engine.onChange(listener);

    expect(engine.isCollapsed('sidebar', 'screen-1')).toBe(false);

    const result1 = engine.toggleCollapse('sidebar', 'screen-1');
    expect(result1).toBe(true);  // now collapsed
    expect(engine.isCollapsed('sidebar', 'screen-1')).toBe(true);

    const result2 = engine.toggleCollapse('sidebar', 'screen-1');
    expect(result2).toBe(false); // now expanded
    expect(engine.isCollapsed('sidebar', 'screen-1')).toBe(false);

    expect(listener).toHaveBeenCalledTimes(2);
  });

  // ── Tabs ───────────────────────────────────────────────────

  it('sets and gets tab index', () => {
    const engine = new LayoutEngine();
    const listener = vi.fn();
    engine.onChange(listener);

    expect(engine.getTabIndex('screen-1:workspace')).toBe(0); // default

    engine.setTabIndex('screen-1:workspace', 2);
    expect(engine.getTabIndex('screen-1:workspace')).toBe(2);

    expect(listener).toHaveBeenCalledTimes(1);
  });

  // ── Lifecycle ──────────────────────────────────────────────

  it('resets for screen — overlays cleared, collapse preserved', () => {
    const engine = new LayoutEngine();

    engine.openOverlay('sidebar');
    engine.toggleCollapse('sidebar', 'screen-1');
    engine.setTabIndex('screen-1:workspace', 2);

    engine.resetForScreen('screen-1');

    // Overlays are cleared
    expect(engine.isOverlayOpen('sidebar')).toBe(false);

    // Collapse is preserved (reset for screen doesn't clear collapse state)
    // Tab indices persist too
    expect(engine.getTabIndex('screen-1:workspace')).toBe(2);
  });

  it('allows unsubscribing from changes', () => {
    const engine = new LayoutEngine();
    const listener = vi.fn();
    const unsub = engine.onChange(listener);

    engine.switchVariant('s1', 'expanded');
    expect(listener).toHaveBeenCalledTimes(1);

    unsub();

    engine.switchVariant('s1', 'compact');
    expect(listener).toHaveBeenCalledTimes(1); // not called again
  });
});