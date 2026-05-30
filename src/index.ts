// ============================================================
// @vict/layout — Public API
// ============================================================

// Grammar
export { LayoutGrammar, createLanguage } from './grammar.js';

// Parser
export { parseLayoutBlueprint } from './parser.js';

// Boot convenience
export { createLayoutGrammarEntry } from './boot-entry.js';

// Validators
export { validateLayoutBlueprint, validateEdge, validateGraph } from './validators.js';

// Renderer
export { Renderer } from './renderer.js';

// Layout Engine
export { LayoutEngine } from './layout-engine.js';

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
} from './types.js';