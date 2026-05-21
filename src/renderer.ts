// ============================================================
// RENDERER — Builds renderable and resolved trees from screens
// ============================================================
//
// The Renderer converts parsed layout trees into renderable trees
// that adapters (Svelte, dockview, etc.) can walk. resolveScreen()
// bakes in interactive state from LayoutEngine.

import type {
  Screen,
  LayoutContainer,
  LayoutArea,
  LayoutOverlay,
  LayoutNode,
  ScreenAreaItem,
  RenderableItem,
  RenderableArea,
  RenderableContainer,
  RenderableOverlay,
  RenderableNode,
  RenderableScreen,
  ResolvedContainer,
  ResolvedArea,
  ResolvedNode,
  ResolvedOverlay,
  ResolvedTree,
} from './types.js';
import { LayoutEngine } from './layout-engine.js';

// ── Renderer ─────────────────────────────────────────────────

export class Renderer {
  private pieceMap: Map<string, any>;

  constructor(pieceMap?: Map<string, any>) {
    this.pieceMap = pieceMap ?? new Map();
  }

  /** Set or update the piece map (e.g. after boot) */
  setPieceMap(pieces: any[]): void {
    this.pieceMap = new Map();
    for (const piece of pieces) {
      this.pieceMap.set(piece.id, piece);
    }
  }

  /** Get a piece by ID */
  getPiece(id: string): any | undefined {
    return this.pieceMap.get(id);
  }

  // ── Build Renderable Screens ──────────────────────────────

  /** Build renderable screens from parsed screens */
  buildScreens(): RenderableScreen[] {
    // Screens must be set externally (by boot factory or app)
    // This method is for when screens are already available
    throw new Error('Renderer.buildScreens() requires screens. Use buildScreensFrom() instead.');
  }

  /** Build renderable screens from a given set of parsed screens */
  buildScreensFrom(screens: Screen[]): RenderableScreen[] {
    return screens.map(screen => this.buildRenderableScreen(screen));
  }

  private buildRenderableScreen(screen: Screen): RenderableScreen {
    return {
      screenId: screen.id,
      does: screen.does,
      root: this.buildRenderableContainer(screen.root),
      overlays: screen.overlays.map(o => this.buildRenderableOverlay(o)),
    };
  }

  private buildRenderableContainer(container: LayoutContainer): RenderableContainer {
    const result: RenderableContainer = {
      direction: container.direction,
      children: (container.children ?? []).map(child => this.buildRenderableNode(child)),
    };

    if (container.width != null) result.width = container.width;
    if (container.height != null) result.height = container.height;
    if (container.flex != null) result.flex = container.flex;
    if (container.min != null) result.min = container.min;
    if (container.max != null) result.max = container.max;
    if (container.resizable != null) result.resizable = container.resizable;

    if (container.variants) {
      result.variants = {};
      for (const [name, children] of Object.entries(container.variants)) {
        result.variants[name] = children.map(child => this.buildRenderableNode(child));
      }
      result.activeVariant = container.active ?? Object.keys(container.variants)[0];
    }

    return result;
  }

  private buildRenderableNode(node: LayoutNode): RenderableNode {
    if ('direction' in node) {
      return this.buildRenderableContainer(node);
    } else {
      return this.buildRenderableArea(node);
    }
  }

  private buildRenderableArea(area: LayoutArea): RenderableArea {
    const result: RenderableArea = {
      name: area.name,
      items: (area.items ?? []).map(item => this.buildRenderableItem(item)),
    };

    if (area.flex != null) result.flex = area.flex;
    if (area.width != null) result.width = area.width;
    if (area.height != null) result.height = area.height;
    if (area.min != null) result.min = area.min;
    if (area.max != null) result.max = area.max;
    if (area.scroll != null) result.scroll = area.scroll;
    if (area.sticky != null) result.sticky = area.sticky;
    if (area.collapsible != null) result.collapsible = area.collapsible;
    if (area.resizable != null) result.resizable = area.resizable;

    if (area.tabs) {
      result.tabs = area.tabs.map(tab => ({
        label: tab.label,
        items: tab.items.map(item => this.buildRenderableItem(item)),
      }));
    }

    return result;
  }

  private buildRenderableItem(item: ScreenAreaItem): RenderableItem {
    switch (item.kind) {
      case 'output': {
        const piece = this.pieceMap.get(item.id);
        const result: RenderableItem = {
          kind: 'output',
          pieceId: item.id,
        };

        if (piece) {
          if (piece.properties?.format) (result as any).format = piece.properties.format;
          if (piece.properties?.source) (result as any).source = piece.properties.source;
          if (piece.properties?.display) (result as any).display = piece.properties.display;
          if (piece.properties?.component) (result as any).component = piece.properties.component;
        }

        if (item.itemActions) (result as any).itemActions = item.itemActions;
        if (item.itemTap) (result as any).itemTap = item.itemTap;
        if (item.containsInputs) (result as any).containsInputs = item.containsInputs;

        if (!piece) {
          return { kind: 'missing', message: `Piece "${item.id}" not found in pool` };
        }

        return result;
      }

      case 'heading':
        return { kind: 'heading', text: item.text };

      case 'separator':
        return { kind: 'separator' };

      case 'variant-switcher':
        // variant-switcher is resolved at render time with actual variant names
        // The renderer fills these in when building from a screen with variants
        return { kind: 'variant-switcher', variants: [], active: '' };

      case 'overlay-trigger':
        return { kind: 'overlay-trigger', overlayId: item.overlay, anchor: '', label: '' };
    }
  }

  private buildRenderableOverlay(overlay: LayoutOverlay): RenderableOverlay {
    const result: RenderableOverlay = {
      id: overlay.id,
      anchor: overlay.anchor,
      items: (overlay.items ?? []).map(item => this.buildRenderableItem(item)),
    };

    if (overlay.width != null) result.width = overlay.width;
    if (overlay.height != null) result.height = overlay.height;
    if (overlay.blocking != null) result.blocking = overlay.blocking;
    if (overlay.trigger != null) result.trigger = overlay.trigger;
    if (overlay.scroll != null) result.scroll = overlay.scroll;
    if (overlay.label != null) result.label = overlay.label;

    return result;
  }

  // ── Resolve Screen with Interactive State ──────────────────

  /** Resolve a screen with LayoutEngine state, producing a ResolvedTree */
  resolveScreen(screen: Screen, engine: LayoutEngine): ResolvedTree {
    const chromeItems: RenderableItem[] = [];

    // Collect overlay triggers from overlays that have a trigger property
    for (const overlay of screen.overlays) {
      if (overlay.label || overlay.trigger) {
        chromeItems.push({
          kind: 'overlay-trigger',
          overlayId: overlay.id,
          anchor: overlay.anchor,
          label: overlay.label ?? overlay.id,
        });
      }
    }

    const resolvedRoot = this.resolveContainer(screen.root, screen.id, engine);

    return {
      screenId: screen.id,
      children: resolvedRoot.children,
      overlays: screen.overlays.map(o => this.resolveOverlay(o, engine)),
      chromeItems,
    };
  }

  private resolveNode(node: LayoutNode, screenId: string, engine: LayoutEngine): ResolvedNode {
    if ('direction' in node) {
      return this.resolveContainer(node, screenId, engine);
    } else {
      return this.resolveArea(node, screenId, engine);
    }
  }

  private resolveContainer(container: LayoutContainer, screenId: string, engine: LayoutEngine): ResolvedContainer {
    // Resolve variants — only include active variant's children
    let children: LayoutNode[];
    if (container.variants) {
      const activeVariant = engine.getActiveVariant(screenId) ?? container.active ?? Object.keys(container.variants)[0];
      children = container.variants[activeVariant] ?? [];
    } else {
      children = container.children ?? [];
    }

    const result: ResolvedContainer = {
      type: 'container',
      direction: container.direction,
      children: children.map(child => this.resolveNode(child, screenId, engine)),
    };

    if (container.width != null) result.width = container.width;
    if (container.height != null) result.height = container.height;
    if (container.flex != null) result.flex = container.flex;
    if (container.min != null) result.min = container.min;
    if (container.max != null) result.max = container.max;
    if (container.resizable != null) result.resizable = container.resizable;

    return result;
  }

  private resolveArea(area: LayoutArea, screenId: string, engine: LayoutEngine): ResolvedArea {
    // Check if area is collapsed
    const isCollapsed = engine.isCollapsed(area.name, screenId);
    if (isCollapsed && area.collapsible) {
      // Return placeholder — will be rendered as collapsed-strip by the adapter
      return {
        type: 'area',
        name: area.name,
        items: [{ kind: 'collapsed-strip', areaName: area.name }],
        collapsible: area.collapsible,
        ...(area.width != null && { width: area.min ?? 36 }),
        ...(area.height != null && { height: area.min ?? 36 }),
      };
    }

    // Resolve tabs
    const items = (area.items ?? []).map(item => {
      if (item.kind === 'variant-switcher') {
        // Fill in variant names from the screen's containers
        return { kind: 'variant-switcher' as const, variants: [], active: engine.getActiveVariant(screenId) ?? '' };
      }
      return this.buildRenderableItem(item);
    });

    // If area has tabs, resolve active tab
    if (area.tabs) {
      const tabKey = `${screenId}:${area.name}`;
      const activeTabIndex = engine.getTabIndex(tabKey);
      const activeTab = area.tabs[activeTabIndex] ?? area.tabs[0];

      items.push({
        kind: 'tab-bar',
        tabs: area.tabs.map(t => ({ label: t.label })),
        activeTab: activeTabIndex,
        areaName: area.name,
      });

      if (activeTab) {
        items.push(...activeTab.items.map(i => this.buildRenderableItem(i)));
      }
    }

    const result: ResolvedArea = {
      type: 'area',
      name: area.name,
      items,
    };

    if (area.flex != null) result.flex = area.flex;
    if (area.width != null) result.width = area.width;
    if (area.height != null) result.height = area.height;
    if (area.min != null) result.min = area.min;
    if (area.max != null) result.max = area.max;
    if (area.scroll != null) result.scroll = area.scroll;
    if (area.sticky != null) result.sticky = area.sticky;
    if (area.collapsible != null) result.collapsible = area.collapsible;
    if (area.resizable != null) result.resizable = area.resizable;

    return result;
  }

  private resolveOverlay(overlay: LayoutOverlay, engine: LayoutEngine): ResolvedOverlay {
    const result: ResolvedOverlay = {
      id: overlay.id,
      anchor: overlay.anchor,
      items: (overlay.items ?? []).map(item => this.buildRenderableItem(item)),
      isOpen: engine.isOverlayOpen(overlay.id),
    };

    if (overlay.width != null) result.width = overlay.width;
    if (overlay.height != null) result.height = overlay.height;
    if (overlay.blocking != null) result.blocking = overlay.blocking;
    if (overlay.scroll != null) result.scroll = overlay.scroll;
    if (overlay.label != null) result.label = overlay.label;

    return result;
  }

  // ── Screen Input Extraction ────────────────────────────────

  /** Get all companion grammar input pieces referenced in layout screens */
  getScreenInputs(screens: Screen[]): string[] {
    const inputIds: string[] = [];

    const walkItems = (items: ScreenAreaItem[]) => {
      for (const item of items) {
        if (item.kind === 'output') {
          if (item.containsInputs) {
            inputIds.push(...item.containsInputs);
          }
          if (item.itemTap) {
            inputIds.push(item.itemTap);
          }
        }
      }
    };

    for (const screen of screens) {
      const walkNode = (node: LayoutNode) => {
        if ('direction' in node) {
          // Container
          if (node.variants) {
            for (const children of Object.values(node.variants)) {
              children.forEach(walkNode);
            }
          } else {
            node.children.forEach(walkNode);
          }
        } else {
          // Area
          if (node.items) walkItems(node.items);
          if (node.tabs) {
            for (const tab of node.tabs) {
              walkItems(tab.items);
            }
          }
        }
      };

      walkNode(screen.root);

      for (const overlay of screen.overlays) {
        if (overlay.items) walkItems(overlay.items);
      }
    }

    return [...new Set(inputIds)];
  }
}