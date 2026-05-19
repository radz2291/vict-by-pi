// ============================================================
// PARSER — Layout blueprint YAML → typed structure
// ============================================================
//
// The grammar owns its YAML format.
// Layout YAML declares screens with containers, areas, overlays.
// The parser maps these to typed Screen objects.

import yaml from 'js-yaml';
import type {
  Screen,
  LayoutContainer,
  LayoutArea,
  LayoutOverlay,
  LayoutTab,
  LayoutNode,
  ScreenAreaItem,
  ParsedLayoutBlueprint,
} from './types.js';

// ── Public API ──────────────────────────────────────────────

/**
 * Parse a layout blueprint YAML string into typed structure.
 * Does not validate piece references — that's the validator's job.
 */
export function parseLayoutBlueprint(yamlString: string): ParsedLayoutBlueprint {
  const raw = yaml.load(yamlString) as any;

  if (!raw || typeof raw !== 'object') {
    throw new Error('Layout blueprint must be a valid YAML object');
  }

  const app = mapApp(raw.app);
  const screens = mapScreens(raw.screens);

  return { app, screens };
}

// ── Internal Mappers ────────────────────────────────────────

function mapApp(raw?: any): { name: string; description: string; version?: string } {
  return {
    name: raw?.name ?? 'Untitled',
    description: raw?.description ?? '',
    ...(raw?.version != null ? { version: String(raw.version) } : {}),
  };
}

function mapScreens(raw?: any[]): Screen[] {
  if (!Array.isArray(raw)) return [];

  return raw.map((s, i) => {
    if (!s || typeof s !== 'object') {
      throw new Error(`Screen at index ${i} must be an object`);
    }

    if (!s.id || typeof s.id !== 'string') {
      throw new Error(`Screen at index ${i} must have a string 'id'`);
    }

    if (!s.root || typeof s.root !== 'object') {
      throw new Error(`Screen "${s.id}" must have a root container`);
    }

    return {
      id: s.id,
      does: s.does ?? '',
      ...(s.default != null ? { default: Boolean(s.default) } : {}),
      ...(s.icon != null ? { icon: String(s.icon) } : {}),
      root: mapContainer(s.root),
      overlays: mapOverlays(s.overlays),
    };
  });
}

function mapContainer(raw: any): LayoutContainer {
  const direction = raw.direction;
  if (direction !== 'row' && direction !== 'column') {
    throw new Error(`Container direction must be 'row' or 'column', got '${direction}'`);
  }

  const container: LayoutContainer = { direction, children: [] };

  // Sizing properties
  if (raw.width != null) container.width = Number(raw.width);
  if (raw.height != null) container.height = Number(raw.height);
  if (raw.flex != null) container.flex = Number(raw.flex);
  if (raw.min != null) container.min = Number(raw.min);
  if (raw.max != null) container.max = Number(raw.max);
  if (raw.resizable != null) container.resizable = Boolean(raw.resizable);

  // Variants — named child sets
  if (raw.variants && typeof raw.variants === 'object') {
    const variants: Record<string, LayoutNode[]> = {};
    for (const [name, children] of Object.entries(raw.variants)) {
      if (!Array.isArray(children)) {
        throw new Error(`Variant "${name}" children must be an array`);
      }
      variants[name] = children.map((c: any) => mapLayoutChild(c));
    }
    container.variants = variants;
    container.active = raw.active ?? Object.keys(variants)[0];
  } else if (raw.children && Array.isArray(raw.children)) {
    // Regular children
    container.children = raw.children.map((c: any) => mapLayoutChild(c));
  } else if (!raw.variants) {
    throw new Error('Container must have either "variants" or "children"');
  }

  return container;
}

function mapLayoutChild(raw: any): LayoutNode {
  if (raw.area) {
    return mapArea(raw);
  } else if (raw.container) {
    return mapContainer(raw.container);
  } else {
    throw new Error(`Layout child must have either "area" or "container" key. Got keys: ${Object.keys(raw).join(', ')}`);
  }
}

function mapArea(raw: any): LayoutArea {
  const name = raw.area;
  if (typeof name !== 'string' || !name) {
    throw new Error(`Area must have a non-empty string "area" key`);
  }

  const area: LayoutArea = { name };

  // Sizing properties
  if (raw.width != null) area.width = Number(raw.width);
  if (raw.height != null) area.height = Number(raw.height);
  if (raw.flex != null) area.flex = Number(raw.flex);
  if (raw.min != null) area.min = Number(raw.min);
  if (raw.max != null) area.max = Number(raw.max);

  // Behavior properties
  if (raw.scroll != null) area.scroll = Boolean(raw.scroll);
  if (raw.sticky != null) {
    if (raw.sticky !== 'top' && raw.sticky !== 'bottom') {
      throw new Error(`Area "${name}" sticky must be 'top' or 'bottom', got '${raw.sticky}'`);
    }
    area.sticky = raw.sticky;
  }
  if (raw.collapsible != null) area.collapsible = Boolean(raw.collapsible);
  if (raw.resizable != null) area.resizable = Boolean(raw.resizable);

  // Items
  if (raw.items && Array.isArray(raw.items)) {
    area.items = raw.items.map(mapScreenItem);
  }

  // Tabs
  if (raw.tabs && Array.isArray(raw.tabs)) {
    area.tabs = raw.tabs.map(mapTab);
  }

  return area;
}

function mapTab(raw: any): LayoutTab {
  if (!raw.label || typeof raw.label !== 'string') {
    throw new Error(`Tab must have a non-empty string "label"`);
  }

  return {
    label: raw.label,
    items: Array.isArray(raw.items) ? raw.items.map(mapScreenItem) : [],
  };
}

function mapOverlays(raw?: any[]): LayoutOverlay[] {
  if (!Array.isArray(raw)) return [];

  return raw.map((o) => {
    if (!o.id || typeof o.id !== 'string') {
      throw new Error('Overlay must have a string "id"');
    }

    const anchors: LayoutOverlay['anchor'][] = ['left', 'right', 'top', 'bottom', 'center'];
    const anchor = o.anchor ?? 'center';
    if (!anchors.includes(anchor)) {
      throw new Error(`Overlay "${o.id}" anchor must be one of: ${anchors.join(', ')}`);
    }

    const overlay: LayoutOverlay = {
      id: o.id,
      anchor,
    };

    // Sizing
    if (o.width != null) overlay.width = Number(o.width);
    if (o.height != null) overlay.height = Number(o.height);

    // Behavior
    if (o.blocking != null) overlay.blocking = Boolean(o.blocking);
    if (o.trigger != null) overlay.trigger = String(o.trigger);
    if (o.scroll != null) overlay.scroll = Boolean(o.scroll);
    if (o.label != null) overlay.label = String(o.label);

    // Items
    if (o.items && Array.isArray(o.items)) {
      overlay.items = o.items.map(mapScreenItem);
    }

    return overlay;
  });
}

function mapScreenItem(raw: any): ScreenAreaItem {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`Screen item must be an object`);
  }

  switch (raw.type) {
    case 'output':
      if (!raw.id || typeof raw.id !== 'string') {
        throw new Error('Output item must have a string "id"');
      }
      return {
        kind: 'output',
        id: raw.id,
        ...(raw['contains-inputs'] ? { containsInputs: raw['contains-inputs'] } : {}),
        ...(raw['containsInputs'] ? { containsInputs: raw['containsInputs'] } : {}),
        ...(raw['item-actions'] ? { itemActions: raw['item-actions'] } : {}),
        ...(raw['itemActions'] ? { itemActions: raw['itemActions'] } : {}),
        ...(raw['item-tap'] ? { itemTap: raw['item-tap'] } : {}),
        ...(raw['itemTap'] ? { itemTap: raw['itemTap'] } : {}),
      };

    case 'heading':
      if (!raw.text || typeof raw.text !== 'string') {
        throw new Error('Heading item must have a string "text"');
      }
      return { kind: 'heading', text: raw.text };

    case 'separator':
      return { kind: 'separator' };

    case 'variant-switcher':
      return { kind: 'variant-switcher' };

    case 'overlay-trigger':
      if (!raw.overlay || typeof raw.overlay !== 'string') {
        throw new Error('Overlay trigger item must have a string "overlay"');
      }
      return { kind: 'overlay-trigger', overlay: raw.overlay };

    default:
      throw new Error(`Unknown screen item type: "${raw.type}". Valid types: output, heading, separator, variant-switcher, overlay-trigger`);
  }
}