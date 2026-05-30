// ============================================================
// ITEM RENDERER — Shared RenderableItem → Svelte rendering
// ============================================================
//
// One place to update when a new `kind` is added to lang-space.
// Used by ItemPanel, TabbedPanel, and Overlay. Panels accept
// an optional override prop for app-specific rendering.

import type { RenderableItem } from '@vict/lang-space';

// ── Types ──────────────────────────────────────────────────

export interface RenderContext {
  /** Get current store data */
  getStoreData: () => Record<string, any[]>;
  /** Inject data into a source */
  inject: (sourceId: string, payload: any) => void;
  /** Toggle an overlay by ID */
  toggleOverlay?: (overlayId: string) => boolean;
}

export interface RenderItemOverride {
  /** Kind to override */
  kind: string;
  /** Custom render function — returns Svelte component + props */
  render: (item: RenderableItem, ctx: RenderContext) => { component: any; props: Record<string, any> } | null;
}

export interface RenderResult {
  /** What to render */
  kind: RenderableItem['kind'];
  /** Display text or label */
  label?: string;
  /** Store data for sink items */
  data?: any[];
  /** CSS class hint */
  cssClass?: string;
  /** Whether this is interactive */
  interactive?: boolean;
  /** Action to dispatch (for buttons/triggers) */
  action?: () => void;
  /** Source piece ID for sinks */
  sourceId?: string;
  /** Input IDs for sink items */
  inputIds?: string[];
  /** Warning message for missing items */
  warning?: string;
  /** Tab data for tab-bar items */
  tabs?: { label: string }[];
  activeTab?: number;
  /** Overlay trigger ID */
  overlayId?: string;
}

/**
 * Render a RenderableItem into a display descriptor.
 *
 * Panels call this to determine what to show for each item.
 * Override allows app-specific rendering (TradingView charts,
 * ChatGPT streaming responses, etc.)
 */
export function renderItem(
  item: RenderableItem,
  ctx: RenderContext,
  overrides?: RenderItemOverride[],
): RenderResult {
  // Check overrides first
  if (overrides) {
    for (const override of overrides) {
      if (override.kind === item.kind) {
        const result = override.render(item, ctx);
        if (result) {
          return { kind: item.kind, interactive: true };
        }
      }
    }
  }

  switch (item.kind) {
    case 'heading':
      return {
        kind: 'heading',
        label: item.text,
        cssClass: 'heading',
      };

    case 'separator':
      return {
        kind: 'separator',
        cssClass: 'separator',
      };

    case 'sink': {
      const storeData = item.source
        ? ctx.getStoreData()[item.source] ?? []
        : [];

      return {
        kind: 'sink',
        label: item.pieceId,
        data: storeData,
        sourceId: item.source,
        inputIds: item.containsInputs,
        interactive: !!(item.itemActions || item.itemTap),
      };
    }

    case 'variant-switcher':
      return {
        kind: 'variant-switcher',
        label: 'Switch variant',
        interactive: true,
      };

    case 'overlay-trigger':
      return {
        kind: 'overlay-trigger',
        label: item.label || item.overlayId,
        overlayId: item.overlayId,
        interactive: true,
        action: ctx.toggleOverlay
          ? () => ctx.toggleOverlay(item.overlayId)
          : undefined,
      };

    case 'tab-bar':
      return {
        kind: 'tab-bar',
        tabs: item.tabs,
        activeTab: item.activeTab,
        interactive: true,
      };

    case 'collapsed-strip':
      return {
        kind: 'collapsed-strip',
        label: item.areaName,
      };

    case 'missing':
      return {
        kind: 'missing',
        warning: item.message,
        cssClass: 'missing',
      };

    default:
      return {
        kind: 'missing',
        warning: `Unknown item kind`,
        cssClass: 'missing',
      };
  }
}
