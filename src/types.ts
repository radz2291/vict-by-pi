// ============================================================
// TYPES — The layout grammar's vocabulary
// ============================================================
//
// Layout is a parallel structural tree, not a data flow.
// These types describe the parsed blueprint structure,
// renderable trees for adapters, and resolved trees
// that bake in interactive state.

// ── Screen Definition ───────────────────────────────────────

export interface Screen {
  id: string;
  does: string;
  default?: boolean;
  icon?: string;
  root: LayoutContainer;
  overlays: LayoutOverlay[];
}

// ── Layout Tree Nodes ───────────────────────────────────────

export interface LayoutContainer {
  direction: 'row' | 'column';
  children: LayoutNode[];
  variants?: Record<string, LayoutNode[]>;
  active?: string;
  width?: number;
  height?: number;
  flex?: number;
  min?: number;
  max?: number;
  resizable?: boolean;
}

export interface LayoutArea {
  name: string;
  items?: ScreenAreaItem[];
  tabs?: LayoutTab[];
  scroll?: boolean;
  sticky?: 'top' | 'bottom';
  collapsible?: boolean;
  resizable?: boolean;
  flex?: number;
  width?: number;
  height?: number;
  min?: number;
  max?: number;
}

export interface LayoutTab {
  label: string;
  items: ScreenAreaItem[];
}

export interface LayoutOverlay {
  id: string;
  anchor: 'left' | 'right' | 'top' | 'bottom' | 'center';
  items?: ScreenAreaItem[];
  width?: number;
  height?: number;
  blocking?: boolean;
  trigger?: string;
  scroll?: boolean;
  label?: string;
}

export type LayoutNode = LayoutContainer | LayoutArea;

// ── Screen Area Items ───────────────────────────────────────
//
// These are NOT grammar types. They're item types within areas
// and overlays. They reference companion grammar pieces by ID.

export type ScreenAreaItem =
  | OutputItem
  | HeadingItem
  | SeparatorItem
  | VariantSwitcherItem
  | OverlayTriggerItem;

export interface OutputItem {
  kind: 'output';
  id: string;
  containsInputs?: string[];
  itemActions?: string[];
  itemTap?: string;
}

export interface HeadingItem {
  kind: 'heading';
  text: string;
}

export interface SeparatorItem {
  kind: 'separator';
}

export interface VariantSwitcherItem {
  kind: 'variant-switcher';
}

export interface OverlayTriggerItem {
  kind: 'overlay-trigger';
  overlay: string;
}

// ── Parsed Layout Blueprint ─────────────────────────────────

export interface ParsedLayoutBlueprint {
  app: { name: string; description: string; version?: string };
  screens: Screen[];
}

// ── Validator Types ──────────────────────────────────────────

export interface LayoutValidationError {
  message: string;
  screenId?: string;
  areaName?: string;
  overlayId?: string;
  pieceId?: string;
}

export interface LayoutValidationResult {
  valid: boolean;
  errors: LayoutValidationError[];
}

// ── Renderable Types ────────────────────────────────────────
//
// The Renderer converts parsed layout trees into renderable
// trees that adapters (Svelte, dockview, etc.) can walk.

export type RenderableItem =
  | { kind: 'heading'; text: string }
  | { kind: 'separator' }
  | { kind: 'output'; pieceId: string; format?: string; source?: string; display?: string; component?: string; itemActions?: string[]; itemTap?: string; containsInputs?: string[] }
  | { kind: 'variant-switcher'; variants: string[]; active: string }
  | { kind: 'tab-bar'; tabs: { label: string }[]; activeTab: number; areaName: string }
  | { kind: 'collapsed-strip'; areaName: string }
  | { kind: 'overlay'; overlayId: string; anchor: string; width?: number; height?: number; blocking: boolean; scroll: boolean; items: RenderableItem[] }
  | { kind: 'overlay-trigger'; overlayId: string; anchor: string; label: string }
  | { kind: 'missing'; message: string };

export interface RenderableArea {
  name: string;
  items: RenderableItem[];
  flex?: number;
  width?: number;
  height?: number;
  min?: number;
  max?: number;
  scroll?: boolean;
  sticky?: 'top' | 'bottom';
  collapsible?: boolean;
  resizable?: boolean;
  tabs?: { label: string; items: RenderableItem[] }[];
}

export interface RenderableContainer {
  direction: 'row' | 'column';
  children: RenderableNode[];
  width?: number;
  height?: number;
  flex?: number;
  min?: number;
  max?: number;
  resizable?: boolean;
  variants?: Record<string, RenderableNode[]>;
  activeVariant?: string;
}

export interface RenderableOverlay {
  id: string;
  anchor: 'left' | 'right' | 'top' | 'bottom' | 'center';
  items: RenderableItem[];
  width?: number;
  height?: number;
  blocking?: boolean;
  trigger?: string;
  scroll?: boolean;
  label?: string;
}

export type RenderableNode = RenderableContainer | RenderableArea;

export interface RenderableScreen {
  screenId: string;
  does: string;
  root: RenderableContainer;
  overlays: RenderableOverlay[];
}

// ── Resolved Types ──────────────────────────────────────────
//
// The resolved tree bakes in interactive state from LayoutEngine.
// Variants are resolved to the active set. Collapsed areas become
// collapsed-strip items. Tabs show the active tab.

export type ResolvedNode = ResolvedContainer | ResolvedArea;

export interface ResolvedContainer {
  type: 'container';
  direction: 'row' | 'column';
  children: ResolvedNode[];
  width?: number;
  height?: number;
  flex?: number;
  min?: number;
  max?: number;
  resizable?: boolean;
}

export interface ResolvedArea {
  type: 'area';
  name: string;
  items: RenderableItem[];
  flex?: number;
  width?: number;
  height?: number;
  min?: number;
  max?: number;
  scroll?: boolean;
  sticky?: 'top' | 'bottom';
  collapsible?: boolean;
  resizable?: boolean;
}

export interface ResolvedOverlay {
  id: string;
  anchor: 'left' | 'right' | 'top' | 'bottom' | 'center';
  items: RenderableItem[];
  width?: number;
  height?: number;
  blocking?: boolean;
  scroll?: boolean;
  label?: string;
  isOpen: boolean;
}

export interface ResolvedTree {
  screenId: string;
  children: ResolvedNode[];
  overlays: ResolvedOverlay[];
  chromeItems: RenderableItem[];
}

// ── Layout State ────────────────────────────────────────────

export interface LayoutState {
  /** Current variant per container path */
  activeVariants: Map<string, string>;
  /** Overlays currently open */
  openOverlays: Set<string>;
  /** Collapsed areas per screen:variant */
  collapsedAreas: Map<string, Set<string>>;
  /** Tab indices per area key */
  tabIndices: Map<string, number>;
}

// ── Boot Factory Types ──────────────────────────────────────

export interface LayoutEntry {
  /** Constructed LayoutGrammar instance */
  grammar: import('./grammar.js').LayoutGrammar;

  /** Pre-parsed blueprint — zero engine nodes, zero edges */
  parsedBlueprint: import('@vict/engine').ParsedBlueprintData;

  /** Parser function for check() support */
  checkParser: (yaml: string) => import('@vict/engine').ParsedBlueprintData;

  /** Parsed screen definitions from layout YAML */
  screens: Screen[];
}

export interface LayoutEntryConfig {
  /** Raw layout blueprint YAML string */
  layoutYaml: string;

  /** Companion grammar pieces for cross-reference validation */
  companionPieces?: any[];
}