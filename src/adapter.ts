// ============================================================
// ADAPTER — ResolvedTree → dockview grid JSON
// ============================================================
//
// Pure logic — zero Svelte dependency. Translates a resolved
// layout tree into dockview's serialized grid format, handles
// flex sizing, collapse pinning, screen switching, and overlay
// state management.
//
// Adapted from ara-studio's LayoutAdapter (489 lines → streamlined).

import type { Orientation } from 'dockview-core';
import type {
  Screen,
  ResolvedTree,
  ResolvedNode,
  ResolvedArea,
  ResolvedContainer,
  ResolvedOverlay,
  RenderableItem,
} from '@vict/lang-space';
import { LayoutEngine, Renderer } from '@vict/lang-space';

// ── Serialized types (matching dockview's internal format) ──

export interface SerializedLeaf {
  type: 'leaf';
  data: {
    id: string;
    component: string;
    params?: Record<string, any>;
    minimumWidth?: number;
    maximumWidth?: number;
    minimumHeight?: number;
    maximumHeight?: number;
  };
  size: number;
  visible?: boolean;
}

export interface SerializedBranch {
  type: 'branch';
  data: SerializedNode[];
  size: number;
}

export type SerializedNode = SerializedLeaf | SerializedBranch;

// ── Panel type resolution (property-driven, not name-driven) ──

export type PanelType = 'tabbed' | 'bar' | 'item';

/** Resolve panel component type from area properties. */
export function resolvePanelType(area: ResolvedArea): PanelType {
  const items = area.items ?? [];
  if (items.some(i => i.kind === 'tab-bar')) return 'tabbed';
  if (area.sticky === 'top' || area.sticky === 'bottom') return 'bar';
  if (area.height != null && area.width == null && area.flex == null) return 'bar';
  return 'item';
}

// ── Callback registry ──────────────────────────────────────
// Functions can't survive JSON serialization, so the adapter
// registers callbacks in a map that panels look up after init.

type PanelCallback = (...args: any[]) => any;

const callbackRegistry = new Map<string, Record<string, PanelCallback>>();

export function registerPanelCallbacks(
  panelId: string,
  callbacks: Record<string, PanelCallback>,
): void {
  const existing = callbackRegistry.get(panelId) ?? {};
  callbackRegistry.set(panelId, { ...existing, ...callbacks });
}

export function getPanelCallbacks(
  panelId: string,
): Record<string, PanelCallback> | undefined {
  return callbackRegistry.get(panelId);
}

export function clearPanelCallbacks(): void {
  callbackRegistry.clear();
}

// ── Adapter Config ─────────────────────────────────────────

export interface AdapterConfig {
  /** The dockview GridviewApi */
  gridApi: any;
  /** Layout engine for interactive state */
  engine: LayoutEngine;
  /** Renderer for resolving screens */
  renderer: Renderer;
  /** Parsed screen definitions */
  screens: Screen[];
  /** Which screen to show first */
  initialScreen: string;
  /** Reactive store data — updated by grammar events */
  getStoreData: () => Record<string, any[]>;
  /** Inject payload into the running app */
  inject: (sourceId: string, payload: any) => void;
}

// ── Adapter Interface ──────────────────────────────────────

export interface Adapter {
  start(): void;
  switchScreen(screenId: string): void;
  getCurrentScreen(): string;
  toggleCollapse(areaName: string): void;
  toggleOverlay(overlayId: string): boolean;
  isOverlayOpen(overlayId: string): boolean;
  getOverlays(): ResolvedOverlay[];
  layout(width: number, height: number): void;
  dispose(): void;
}

// ── Adapter Implementation ─────────────────────────────────

export function createAdapter(config: AdapterConfig): Adapter {
  const { gridApi, engine, renderer, screens, getStoreData, inject } = config;
  let currentScreenId = config.initialScreen;
  let gridWidth = 0;
  let gridHeight = 0;
  let suppressRebuild = false;
  let unsubscribe: (() => void) | null = null;

  function start(): void {
    switchScreen(currentScreenId);
    unsubscribe = engine.onChange(() => rebuild());
  }

  function switchScreen(screenId: string): void {
    currentScreenId = screenId;
    engine.resetForScreen(screenId);
    rebuild();
  }

  function getCurrentScreen(): string {
    return currentScreenId;
  }

  function toggleCollapse(areaName: string): void {
    const panel = gridApi.getPanel(areaName);
    if (!panel) return;

    suppressRebuild = true;
    const isNowCollapsed = engine.toggleCollapse(areaName, currentScreenId);
    suppressRebuild = false;

    if (isNowCollapsed) {
      panel.api.setSize({ width: 36 });
    } else {
      const expandedWidth = getDeclaredWidth(areaName);
      panel.api.setSize({ width: expandedWidth });
    }

    pinSiblingSidePanels(areaName);
  }

  function getOverlays(): ResolvedOverlay[] {
    const screen = screens.find(s => s.id === currentScreenId);
    if (!screen) return [];
    const tree = renderer.resolveScreen(screen, engine);
    return tree.overlays;
  }

  function toggleOverlay(overlayId: string): boolean {
    return engine.toggleOverlay(overlayId);
  }

  function isOverlayOpen(overlayId: string): boolean {
    return engine.isOverlayOpen(overlayId);
  }

  function layout(width: number, height: number): void {
    gridWidth = width;
    gridHeight = height;
    gridApi.layout(width, height);
  }

  function dispose(): void {
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
  }

  // ── Internal ────────────────────────────────────────────

  function rebuild(): void {
    if (suppressRebuild) return;

    const screen = screens.find(s => s.id === currentScreenId);
    if (!screen) return;

    clearPanelCallbacks();

    const tree = renderer.resolveScreen(screen, engine);
    const { width, height } = getGridDimensions();
    const serialized = buildSerializedGrid(tree, width, height);

    try {
      gridApi.fromJSON({
        grid: serialized as any,
        activePanel: findDefaultActivePanel(tree),
      });
    } catch (e) {
      console.warn('Adapter: fromJSON failed, falling back to clear:', e);
      gridApi.clear();
    }
  }

  function getGridDimensions(): { width: number; height: number } {
    if (gridWidth > 0 && gridHeight > 0) {
      return { width: gridWidth, height: gridHeight };
    }
    return {
      width: (gridApi as any).width ?? 1200,
      height: (gridApi as any).height ?? 800,
    };
  }

  function findDefaultActivePanel(tree: ResolvedTree): string | undefined {
    for (const node of tree.children) {
      if (node.type === 'area' && !node.items.some(i => i.kind === 'collapsed-strip')) {
        return node.name;
      }
    }
    for (const node of tree.children) {
      if (node.type === 'area') return node.name;
    }
    return undefined;
  }

  function buildSerializedGrid(
    tree: ResolvedTree,
    width: number,
    height: number,
  ): any {
    const screen = screens.find(s => s.id === currentScreenId);
    const rootDirection = screen?.root.direction ?? 'row';

    const rootNode = buildSerializedChildren(
      tree.children,
      rootDirection,
      width,
      height,
    );

    return {
      root: rootNode,
      width,
      height,
      orientation: rootDirection === 'row' ? 'HORIZONTAL' : 'VERTICAL',
    };
  }

  function buildSerializedChildren(
    children: ResolvedNode[],
    direction: 'row' | 'column',
    available: number,
    orthogonalSize: number,
  ): SerializedNode {
    const isRow = direction === 'row';

    if (children.length === 1) {
      return serializeNode(children[0], isRow, available, orthogonalSize);
    }

    const branchChildren: SerializedNode[] = [];
    const totalFlex = calcTotalFlex(children);

    let fixedTotal = 0;
    let flexCount = 0;
    for (const child of children) {
      const fixedSize = getFixedSize(child);
      if (fixedSize != null) {
        fixedTotal += fixedSize;
      } else if (getChildFlex(child) == null) {
        flexCount++;
      }
    }

    const mainAxisSize = isRow ? available : orthogonalSize;
    const remainingSize = Math.max(mainAxisSize - fixedTotal, 0);

    for (const child of children) {
      const fixedSize = getFixedSize(child);
      let childMainSize: number;

      if (fixedSize != null) {
        childMainSize = fixedSize;
      } else {
        const childFlex = getChildFlex(child);
        if (childFlex != null && totalFlex > 0) {
          childMainSize = Math.round(remainingSize * (childFlex / totalFlex));
        } else {
          const nonFixedCount = children.filter(c => getFixedSize(c) == null).length;
          childMainSize = Math.round(remainingSize / Math.max(1, nonFixedCount));
        }
      }

      if (child.type === 'area') {
        branchChildren.push(buildLeafFromArea(child as ResolvedArea, childMainSize));
      } else {
        const container = child as ResolvedContainer;
        branchChildren.push(
          buildSerializedChildren(
            container.children,
            container.direction,
            isRow ? available : childMainSize,
            isRow ? childMainSize : orthogonalSize,
          ),
        );
      }
    }

    return {
      type: 'branch',
      data: branchChildren,
      size: isRow ? orthogonalSize : available,
    };
  }

  function serializeNode(
    node: ResolvedNode,
    isRow: boolean,
    available: number,
    orthogonalSize: number,
  ): SerializedNode {
    if (node.type === 'area') {
      const area = node as ResolvedArea;
      const size = area.width ?? area.height ?? (isRow ? orthogonalSize : available);
      return buildLeafFromArea(area, size);
    }
    const container = node as ResolvedContainer;
    return buildSerializedChildren(
      container.children,
      container.direction,
      available,
      orthogonalSize,
    );
  }

  function buildLeafFromArea(area: ResolvedArea, size: number): SerializedLeaf {
    const panelType = resolvePanelType(area);
    const isCollapsed = engine.isCollapsed(area.name, currentScreenId);

    // Register callbacks
    if (area.collapsible) {
      registerPanelCallbacks(area.name, {
        onToggle: () => toggleCollapse(area.name),
      });
    }

    // Collect source store IDs from sink items
    const sourceIds = (area.items ?? [])
      .filter((i: any) => i.kind === 'sink' && i.source)
      .map((i: any) => i.source as string);

    // Collect input IDs from items with containsInputs
    const inputIds = (area.items ?? [])
      .filter((i: any) => i.kind === 'sink' && i.containsInputs)
      .flatMap((i: any) => i.containsInputs as string[]);

    registerPanelCallbacks(area.name, {
      getStoreData: () => {
        const all = getStoreData();
        const filtered: Record<string, any[]> = {};
        for (const id of sourceIds) {
          if (all[id]) filtered[id] = all[id];
        }
        return filtered;
      },
      inject: (inputId: string, payload: any) => inject(inputId, payload),
    });

    return {
      type: 'leaf',
      data: {
        id: area.name,
        component: 'default',
        params: {
          panelType,
          panelProps: {
            areaName: area.name,
            items: area.items ?? [],
            collapsed: isCollapsed,
            collapsible: area.collapsible ?? false,
            scroll: area.scroll ?? true,
            inputIds,
          },
        },
        minimumWidth: area.min ?? 36,
        maximumWidth: area.max ?? 5000,
        minimumHeight: area.min ?? 32,
        maximumHeight: area.max ?? 5000,
      },
      size: isCollapsed ? 36 : size,
    };
  }

  // ── Sizing helpers ──────────────────────────────────────

  function calcTotalFlex(children: ResolvedNode[]): number {
    let total = 0;
    for (const child of children) {
      const flex = getChildFlex(child);
      if (flex != null) total += flex;
    }
    return total;
  }

  function getChildFlex(child: ResolvedNode): number | null {
    if (child.type === 'area') return (child as ResolvedArea).flex ?? null;
    if (child.type === 'container') return (child as ResolvedContainer).flex ?? null;
    return null;
  }

  function getFixedSize(child: ResolvedNode): number | null {
    if (child.type === 'area') {
      const area = child as ResolvedArea;
      if (engine.isCollapsed(area.name, currentScreenId)) return 36;
      return area.width ?? area.height ?? null;
    }
    return null;
  }

  function getDeclaredWidth(areaName: string): number {
    const screen = screens.find(s => s.id === currentScreenId);
    if (!screen) return 300;
    const area = findAreaInNode(screen.root, areaName);
    return area?.width ?? 300;
  }

  function findAreaInNode(node: any, areaName: string): any {
    if (node.children) {
      for (const child of node.children) {
        const found = findAreaInNode(child, areaName);
        if (found) return found;
      }
    } else if (node.name === areaName) {
      return node;
    }
    return undefined;
  }

  function pinSiblingSidePanels(changedArea: string): void {
    const sidePanels = getSidePanelsInScreen();
    for (const name of sidePanels) {
      if (name === changedArea) continue;
      if (engine.isCollapsed(name, currentScreenId)) continue;
      const panel = gridApi.getPanel(name);
      if (!panel) continue;
      panel.api.setSize({ width: getDeclaredWidth(name) });
    }
  }

  function getSidePanelsInScreen(): string[] {
    const screen = screens.find(s => s.id === currentScreenId);
    if (!screen) return [];
    const sidePanels: string[] = [];
    const walk = (node: any) => {
      if (node.children) {
        for (const child of node.children) walk(child);
      } else if (node.name && node.collapsible) {
        sidePanels.push(node.name);
      }
    };
    walk(screen.root);
    return sidePanels;
  }

  return {
    start,
    switchScreen,
    getCurrentScreen,
    toggleCollapse,
    toggleOverlay,
    isOverlayOpen,
    getOverlays,
    layout,
    dispose,
  };
}
