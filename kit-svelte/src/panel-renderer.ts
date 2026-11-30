// ============================================================
// PANEL RENDERER — dockview panel factory + callback registry
// ============================================================
//
// Maps panel types to component names and manages the callback
// registry for non-serializable functions. The adapter registers
// callbacks here; panels look them up after dockview initializes.
//
// This module is UI-framework agnostic at the type level —
// the actual Svelte mounting happens in the consuming app's
// panel components, not here.

import { registerPanelCallbacks, clearPanelCallbacks } from './adapter.js';
import type { RenderItemOverride } from './item-renderer.js';

// ── Types ──────────────────────────────────────────────────

export type PanelType = 'item' | 'tabbed' | 'bar';

export interface PanelProps {
  areaName: string;
  items: any[];
  collapsed?: boolean;
  collapsible?: boolean;
  scroll?: boolean;
  inputIds?: string[];
  getStoreData?: () => Record<string, any[]>;
  inject?: (inputId: string, payload: any) => void;
  onToggle?: () => void;
  renderItem?: RenderItemOverride;
}

// Re-export the canonical RenderItemOverride from item-renderer
// (panel-renderer kept its own copy for decoupling, but the canonical
// typed version lives in item-renderer)

// Re-export callback registry for convenience
export { registerPanelCallbacks, getPanelCallbacks, clearPanelCallbacks };
export type { RenderItemOverride } from './item-renderer.js';

// ── Panel component registry ───────────────────────────────
//
// Maps panelType strings to dockview component names.
// The consuming app registers these components with dockview.
// Standard mapping:
//   'item'    → ItemPanel
//   'tabbed'  → TabbedPanel
//   'bar'     → BarPanel

const PANEL_COMPONENT_MAP: Record<PanelType, string> = {
  item: 'item',
  tabbed: 'tabbed',
  bar: 'bar',
};

// ── registerPanels ──────────────────────────────────────────
//
// Returns the dockview component map for createGridview().
// The consuming app spreads this into the dockview config.

export function registerPanels(): Record<string, any> {
  return {
    item: PANEL_COMPONENT_MAP.item,
    tabbed: PANEL_COMPONENT_MAP.tabbed,
    bar: PANEL_COMPONENT_MAP.bar,
  };
}

// ── resolvePanelType ────────────────────────────────────────
//
// Determines which panel component to use for an area.
// Property-driven — no naming conventions:
//   - tab-bar items → TabbedPanel
//   - sticky top/bottom or fixed height (no width, no flex) → BarPanel
//   - Everything else → ItemPanel

export function resolvePanelType(area: any): PanelType {
  if (area.items?.some((i: any) => i.kind === 'tab-bar')) return 'tabbed';
  if (area.sticky === 'top' || area.sticky === 'bottom') return 'bar';
  if (area.height != null && area.width == null && area.flex == null) return 'bar';
  return 'item';
}