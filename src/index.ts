// ============================================================
// @vict/kit-svelte — Public API
// ============================================================
//
// Svelte UI adapter for Vict apps. Translates framework output
// (ResolvedTree, stores, grammar events) into human-facing
// SvelteKit + dockview layouts.
//
// This is an ADAPTER — it consumes framework output and
// translates it for human users. It does NOT implement engine
// contracts. It does NOT process nodes. It does NOT validate
// types.

// ── Adapter ────────────────────────────────────────────────

export { createAdapter } from './adapter.js';
export type {
  Adapter,
  AdapterConfig,
  SerializedLeaf,
  SerializedBranch,
  SerializedNode,
  PanelType,
} from './adapter.js';
export {
  resolvePanelType,
  registerPanelCallbacks,
  getPanelCallbacks,
  clearPanelCallbacks,
} from './adapter.js';

// ── Panel Renderer ─────────────────────────────────────────

export {
  registerPanels,
  createPanelComponents,
} from './panel-renderer.js';

// ── Item Renderer ──────────────────────────────────────────

export { renderItem } from './item-renderer.js';
export type {
  RenderContext,
  RenderItemOverride,
  RenderResult,
} from './item-renderer.js';

// ── Boot ───────────────────────────────────────────────────

export { bootVict } from './boot.js';
export type {
  BootConfig,
  BootedApp,
  GrammarConfig,
} from './boot.js';
