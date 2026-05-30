// ============================================================
// PANEL RENDERER — dockview panel factory + callback bridge
// ============================================================
//
// dockview creates GridviewPanel instances via createComponent().
// This module provides:
//   - registerPanels() — registers panel components with dockview
//   - Panel routing is property-driven, not name-driven
//
// Callbacks (like onToggle) are NOT passed through serialized
// params (functions can't survive JSON). Instead, the adapter
// registers callbacks in the registry (from adapter.ts) and
// panels look them up after init.

import type { GridviewApi } from 'dockview-core';
import { getPanelCallbacks } from './adapter.js';

// ── Panel registration ─────────────────────────────────────
//
// All panels register as the same dockview component ('default').
// The panelType param (set by the adapter) determines which
// Svelte component to mount. This is the property-driven approach.

/**
 * Register panel components with dockview.
 * Returns the components object to pass to createGridview().
 *
 * In a real Svelte app, this imports the actual Svelte components.
 * The panel renderer looks up callbacks from the adapter's registry
 * after dockview calls init().
 */
export function registerPanels(): Record<string, any> {
  // In production, this would be:
  // return { default: PanelRenderer };
  // For now, return a marker that the app overrides.
  return {
    default: {
      // The actual panel component is registered by the app
      // using the panel-renderer module's class.
      // This is a placeholder for the registration pattern.
    },
  };
}

/**
 * Build the dockview component factory.
 *
 * The app calls this to get the component map that dockview uses
 * to create panels. Each panel gets mounted with the correct
 * Svelte component based on the panelType from serialized params.
 */
export function createPanelComponents(svelteComponents: {
  ItemPanel: any;
  TabbedPanel: any;
  BarPanel: any;
}): Record<string, any> {
  return {
    default: createPanelClass(svelteComponents),
  };
}

/**
 * Create a panel class that mounts the right Svelte component.
 * The panelType from serialized params determines which component.
 */
function createPanelClass(components: {
  ItemPanel: any;
  TabbedPanel: any;
  BarPanel: any;
}) {
  return class VictPanel {
    private element: HTMLElement;
    private mounted: any = null;

    constructor(id: string, component: string, api: any) {
      this.element = document.createElement('div');
      this.element.style.overflow = 'hidden';
      this.element.style.height = '100%';
    }

    init(params: any): void {
      const panelType = params.params?.panelType ?? 'item';
      const panelProps = params.params?.panelProps ?? {};
      const callbacks = getPanelCallbacks(params.id) ?? {};

      // Strip non-serializable values
      const safeProps: Record<string, any> = {};
      for (const [key, value] of Object.entries(panelProps)) {
        if (typeof value !== 'function') {
          safeProps[key] = value;
        }
      }

      const Component = resolveSvelteComponent(panelType, components);

      // In production with Svelte 5:
      // this.mounted = mount(Component, { target: this.element, props: { ...safeProps, ...callbacks } });
      // For now, store the resolved component for testing.
      (this as any)._panelType = panelType;
      (this as any)._component = Component;
      (this as any)._props = { ...safeProps, ...callbacks };
    }

    update(params: any): void {
      // No-op — reactivity handled by store subscription
    }

    dispose(): void {
      // In production: if (this.mounted) unmount(this.mounted);
      this.mounted = null;
    }

    getComponent(): HTMLElement {
      return this.element;
    }
  };
}

function resolveSvelteComponent(
  panelType: string,
  components: { ItemPanel: any; TabbedPanel: any; BarPanel: any },
): any {
  switch (panelType) {
    case 'tabbed': return components.TabbedPanel;
    case 'bar': return components.BarPanel;
    default: return components.ItemPanel;
  }
}
