// ============================================================
// @vict/kit-svelte — SvelteKit frontend adapter for Vict
// ============================================================
//
// This is the first adapter package. It consumes framework output
// and translates it for human users via SvelteKit + dockview.
// It does NOT implement engine contracts. It does NOT process
// nodes. It depends on core; core never depends on it.
// See principles rules 22–26: "The Edge".

// Adapter — ResolvedTree → dockview grid layout
export { createAdapter, registerPanelCallbacks, getPanelCallbacks, clearPanelCallbacks } from './adapter.js';
export type { Adapter, AdapterConfig, SerializedLeaf, SerializedBranch, SerializedNode, SerializedGrid } from './adapter.js';

// Panel Renderer — component mapping + callback registry
export { registerPanels, resolvePanelType } from './panel-renderer.js';
export type { PanelType, PanelProps } from './panel-renderer.js';

// Item Renderer — RenderableItem → descriptor mapping
export { renderItem, renderItems } from './item-renderer.js';
export type { RenderDescriptor } from './item-renderer.js';

// Connector — HTTP client for Vict server
export { VictConnector } from './connector.js';
export type { ConnectorConfig, ExecuteResult, StateResult } from './connector.js';

// Boot — connect to running Vict server
export { connectVict } from './boot.js';
export type { ConnectConfig, ConnectedApp } from './boot.js';
