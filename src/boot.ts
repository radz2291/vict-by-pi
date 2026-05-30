// ============================================================
// BOOT — connectVict: Connect to a running Vict HTTP server
// ============================================================
//
// The old bootVict() tried to boot the Vict engine in-process
// inside SvelteKit. That doesn't work because grammar instances
// (functions, closures) don't survive SvelteKit's JSON
// serialization between server and client, and process.env /
// filesystem don't exist in the browser.
//
// The new architecture:
//   1. Vict CLI server runs the engine (Node.js, HTTP)
//   2. SvelteKit connects to it via connectVict()
//   3. connectVict() creates Renderer + LayoutEngine (pure
//      computation, runs in browser fine) and an HTTP connector
//
// connectVict does NOT parse YAML. Does NOT create grammar
// instances. Does NOT boot the engine. It connects to one that's
// already running.

import { LayoutEngine } from '@vict/lang-space';
import { Renderer } from '@vict/lang-space';
import type { Screen } from '@vict/lang-space';
import { VictConnector } from './connector.js';
import type { StateResult } from './connector.js';

// ── Types ──────────────────────────────────────────────────

export interface ConnectConfig {
  /** URL of the running Vict HTTP server (e.g. 'http://localhost:4321') */
  serverUrl: string;
  /** Pre-parsed screens (from layout YAML, resolved server-side via +page.server.ts) */
  screens: Screen[];
}

export interface ConnectedApp {
  /** Renderer for resolving screens into layout trees */
  renderer: Renderer;
  /** LayoutEngine for interactive state (collapse, overlays, tabs, variants) */
  engine: LayoutEngine;
  /** Execute a flow at a source node */
  execute: (nodeId: string, payload: any) => Promise<any>;
  /** Read store data by store ID */
  read: (storeId: string) => Promise<any[]>;
  /** Subscribe to store changes. Returns unsubscribe function. */
  subscribe: (onUpdate: (stores: Record<string, any[]>) => void) => () => void;
  /** Get the current app state */
  state: () => Promise<StateResult>;
  /** The underlying HTTP connector (for advanced use) */
  connector: VictConnector;
}

// ── connectVict ────────────────────────────────────────────

/**
 * Connect to a running Vict HTTP server.
 *
 * This is the browser-side entry point. It:
 * 1. Creates Renderer + LayoutEngine (pure computation)
 * 2. Fetches initial state from the Vict server to populate the renderer
 * 3. Returns a ConnectedApp with execute, read, subscribe, state
 *
 * The Vict server must already be running:
 *   npx tsx runtime/src/cli.ts ./my-app --port=4321
 */
export async function connectVict(config: ConnectConfig): Promise<ConnectedApp> {
  const { serverUrl, screens } = config;

  // 1. Create HTTP connector
  const connector = new VictConnector(serverUrl);

  // 2. Fetch initial state to populate renderer's piece map
  const initialState = await connector.state();

  // 3. Create renderer and set piece map from server state
  const renderer = new Renderer();
  renderer.setPieceMap(initialState.pieces);

  // 4. Create layout engine (pure state, no server dependency)
  const engine = new LayoutEngine();

  // 5. Build connected app interface
  const connectedApp: ConnectedApp = {
    renderer,
    engine,

    execute: (nodeId: string, payload: any) =>
      connector.execute(nodeId, payload),

    read: (storeId: string) =>
      connector.readStore(storeId),

    subscribe: (onUpdate: (stores: Record<string, any[]>) => void) =>
      connector.subscribe(onUpdate),

    state: () => connector.state(),

    connector,
  };

  return connectedApp;
}
