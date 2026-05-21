// ============================================================
// LAYOUT ENGINE — Interactive state management per screen
// ============================================================
//
// Manages:
//   - Variant switching (which variant set is active in a container)
//   - Area collapse (whether a collapsible area is collapsed)
//   - Tab selection (which tab is active in a tabbed area)
//   - Overlay open/close (which overlays are visible)
//   - Navigation resets: overlays cleared, collapse preserved
//
// Every mutation calls notify() which triggers the listener.
// The adapter (Svelte page) subscribes and re-resolves the tree.

import type { LayoutState } from './types.js';

export class LayoutEngine {
  private state: LayoutState;
  private listeners = new Set<() => void>();

  constructor() {
    this.state = {
      activeVariants: new Map(),
      openOverlays: new Set(),
      collapsedAreas: new Map(),
      tabIndices: new Map(),
    };
  }

  // ── Variants ──────────────────────────────────────────────

  /** Get the active variant name for a screen */
  getActiveVariant(screenId: string): string | undefined {
    return this.state.activeVariants.get(screenId);
  }

  /** Switch to a different variant */
  switchVariant(screenId: string, variantName: string): void {
    this.state.activeVariants.set(screenId, variantName);
    this.notify();
  }

  // ── Overlays ──────────────────────────────────────────────

  /** Check if an overlay is open */
  isOverlayOpen(id: string): boolean {
    return this.state.openOverlays.has(id);
  }

  /** Toggle an overlay open/closed */
  toggleOverlay(id: string): boolean {
    if (this.state.openOverlays.has(id)) {
      this.state.openOverlays.delete(id);
    } else {
      this.state.openOverlays.add(id);
    }
    this.notify();
    return this.state.openOverlays.has(id);
  }

  /** Open an overlay */
  openOverlay(id: string): void {
    this.state.openOverlays.add(id);
    this.notify();
  }

  /** Close an overlay */
  closeOverlay(id: string): void {
    this.state.openOverlays.delete(id);
    this.notify();
  }

  /** Close all overlays */
  closeAllOverlays(): void {
    this.state.openOverlays.clear();
    this.notify();
  }

  // ── Collapse ──────────────────────────────────────────────

  /** Check if an area is collapsed */
  isCollapsed(areaName: string, screenId: string, variantName?: string): boolean {
    const key = variantName ? `${screenId}:${variantName}` : `${screenId}`;
    const collapsed = this.state.collapsedAreas.get(key);
    return collapsed?.has(areaName) ?? false;
  }

  /** Toggle area collapse */
  toggleCollapse(areaName: string, screenId: string, variantName?: string): boolean {
    const key = variantName ? `${screenId}:${variantName}` : `${screenId}`;
    let collapsed = this.state.collapsedAreas.get(key);
    if (!collapsed) {
      collapsed = new Set();
      this.state.collapsedAreas.set(key, collapsed);
    }

    if (collapsed.has(areaName)) {
      collapsed.delete(areaName);
    } else {
      collapsed.add(areaName);
    }
    this.notify();
    return collapsed.has(areaName);
  }

  // ── Tabs ──────────────────────────────────────────────────

  /** Get the active tab index for an area */
  getTabIndex(key: string): number {
    return this.state.tabIndices.get(key) ?? 0;
  }

  /** Set the active tab index for an area */
  setTabIndex(key: string, index: number): void {
    this.state.tabIndices.set(key, index);
    this.notify();
  }

  // ── Lifecycle ──────────────────────────────────────────────

  /** Reset overlay state for a screen switch. Collapse state is preserved. */
  resetForScreen(_screenId: string): void {
    // Navigation resets overlay state
    this.state.openOverlays.clear();
    this.notify();
  }

  /** Subscribe to state changes. Supports multiple listeners. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // ── Internal ───────────────────────────────────────────────

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}