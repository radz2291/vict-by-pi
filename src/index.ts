// ============================================================
// @vict/layout — Public API
// ============================================================

// Grammar
export { LayoutGrammar } from './grammar.js';

// Parser
export { parseLayoutBlueprint } from './parser.js';

// Validators
export { validateLayoutBlueprint, validateEdge, validateGraph } from './validators.js';

// Renderer
export { Renderer } from './renderer.js';

// Layout Engine
export { LayoutEngine } from './layout-engine.js';

// Boot Factory
export { createLayoutEntry, createRenderer, createLayoutEngine } from './boot-factory.js';

// Types
export type {
  Screen,
  LayoutContainer,
  LayoutArea,
  LayoutTab,
  LayoutOverlay,
  LayoutNode,
  ScreenAreaItem,
  OutputItem,
  HeadingItem,
  SeparatorItem,
  VariantSwitcherItem,
  OverlayTriggerItem,
  ParsedLayoutBlueprint,
  LayoutValidationError,
  LayoutValidationResult,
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
  LayoutState,
  LayoutEntry,
  LayoutEntryConfig,
} from './types.js';