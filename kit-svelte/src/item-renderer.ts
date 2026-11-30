// ============================================================
// ITEM RENDERER — RenderableItem → UI element mapping
// ============================================================
//
// Shared function for rendering RenderableItem[] arrays.
// One place to update when a new `kind` is added.
// Panels accept an optional override prop for custom rendering.
//
// This module returns plain descriptor objects — the actual
// Svelte rendering happens in the panel components.

import type { RenderableItem } from '@vict/lang-space';

// ── Types ──────────────────────────────────────────────────

export type RenderItemOverride = {
  heading?: (text: string) => RenderDescriptor;
  separator?: () => RenderDescriptor;
  sink?: (item: RenderableItem & { kind: 'sink' }) => RenderDescriptor;
  'variant-switcher'?: (item: RenderableItem & { kind: 'variant-switcher' }) => RenderDescriptor;
  'overlay-trigger'?: (item: RenderableItem & { kind: 'overlay-trigger' }) => RenderDescriptor;
  missing?: (message: string) => RenderDescriptor;
};

export interface RenderDescriptor {
  kind: string;
  props: Record<string, any>;
}

// ── renderItem ──────────────────────────────────────────────
//
// Maps each RenderableItem kind to a render descriptor.
// Panels use this to build their UI. Override any kind
// by passing a RenderItemOverride.

export function renderItem(item: RenderableItem, override?: RenderItemOverride): RenderDescriptor {
  switch (item.kind) {
    case 'heading': {
      if (override?.heading) return override.heading(item.text);
      return { kind: 'heading', props: { text: item.text, uppercase: true } };
    }

    case 'separator': {
      if (override?.separator) return override.separator();
      return { kind: 'separator', props: {} };
    }

    case 'sink': {
      if (override?.sink) return override.sink(item as RenderableItem & { kind: 'sink' });
      return {
        kind: 'sink',
        props: {
          pieceId: (item as any).pieceId,
          format: (item as any).format,
          source: (item as any).source,
          display: (item as any).display,
          component: (item as any).component,
          itemActions: (item as any).itemActions,
          itemTap: (item as any).itemTap,
          containsInputs: (item as any).containsInputs,
        },
      };
    }

    case 'variant-switcher': {
      if (override?.['variant-switcher']) return override['variant-switcher'](item as any);
      return {
        kind: 'variant-switcher',
        props: {
          variants: (item as any).variants ?? [],
          active: (item as any).active ?? '',
        },
      };
    }

    case 'overlay-trigger': {
      if (override?.['overlay-trigger']) return override['overlay-trigger'](item as any);
      return {
        kind: 'overlay-trigger',
        props: {
          overlayId: (item as any).overlayId,
          anchor: (item as any).anchor ?? '',
          label: (item as any).label ?? 'Open',
        },
      };
    }

    case 'tab-bar': {
      // Tab bars are handled by TabbedPanel — not rendered as items
      return {
        kind: 'tab-bar',
        props: {
          tabs: (item as any).tabs ?? [],
          activeTab: (item as any).activeTab ?? 0,
          areaName: (item as any).areaName ?? '',
        },
      };
    }

    case 'collapsed-strip': {
      // Collapsed strips are rendered as minimal UI by the containing panel
      return {
        kind: 'collapsed-strip',
        props: { areaName: (item as any).areaName ?? '' },
      };
    }

    case 'missing': {
      if (override?.missing) return override.missing((item as any).message);
      return {
        kind: 'missing',
        props: { message: (item as any).message ?? 'Piece not found' },
      };
    }

    default: {
      // Unknown kind — render as missing
      return {
        kind: 'missing',
        props: { message: `Unknown item kind: ${(item as any).kind}` },
      };
    }
  }
}

// ── renderItems ─────────────────────────────────────────────
//
// Convenience: render a whole array of items at once.
// Filters out collapsed-strip items (those are handled by
// the panel's collapse logic, not rendered inline).

export function renderItems(items: RenderableItem[], override?: RenderItemOverride): RenderDescriptor[] {
  return items
    .filter(item => item.kind !== 'collapsed-strip')
    .map(item => renderItem(item, override));
}