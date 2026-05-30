// ============================================================
// CONNECTOR — HTTP client for a running Vict server
// ============================================================
//
// Replaces bootVict's in-process engine boot with remote HTTP
// calls. The Vict engine runs as a standalone server (via the
// runtime CLI). This connector talks to it from the browser.
//
// Architecture:
//   Vict CLI server (Node.js)     ← runs engine, grammars, stores
//   SvelteKit app (browser)       ← renders UI, calls Vict via HTTP
//
// This is the only piece that knows about HTTP — the adapter
// and panels just call execute() and read() like before.

export interface ConnectorConfig {
  /** Base URL of the running Vict HTTP server (e.g. 'http://localhost:4321') */
  serverUrl: string;
}

export interface ExecuteResult {
  result: any;
  events: any[];
  targets: any[];
}

export interface StateResult {
  pieces: any[];
  flows: any[];
  dataStores: Record<string, any[]>;
  engine: {
    nodes: any[];
    edges: any[];
  };
}

/**
 * HTTP connector — thin client that talks to a running Vict server.
 *
 * Usage:
 *   const connector = new VictConnector('http://localhost:4321');
 *   const result = await connector.execute('my-source', { data: 42 });
 *   const state = await connector.state();
 */
export class VictConnector {
  private baseUrl: string;

  constructor(serverUrl: string) {
    this.baseUrl = serverUrl.replace(/\/$/, '');
  }

  /**
   * Execute a flow by injecting data at a source node.
   * Returns the execution result, events, and downstream targets.
   */
  async execute(nodeId: string, payload: any): Promise<ExecuteResult> {
    const res = await fetch(`${this.baseUrl}/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nodeId, payload }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Vict execute failed (${res.status}): ${text}`);
    }

    return res.json();
  }

  /**
   * Get the full app state: pieces, flows, data stores, graph.
   */
  async state(): Promise<StateResult> {
    const res = await fetch(`${this.baseUrl}/state`);

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Vict state failed (${res.status}): ${text}`);
    }

    return res.json();
  }

  /**
   * Read data from a specific store.
   */
  async readStore(storeId: string): Promise<any[]> {
    const state = await this.state();
    return state.dataStores?.[storeId] ?? [];
  }

  /**
   * Poll for store changes at a fixed interval.
   * Returns an unsubscribe function.
   *
   * This is the simplest reactive mechanism. SSE or WebSocket
   * can be added later as an optimization.
   */
  subscribe(
    onUpdate: (stores: Record<string, any[]>) => void,
    intervalMs: number = 1000,
  ): () => void {
    let active = true;

    const poll = async () => {
      if (!active) return;
      try {
        const state = await this.state();
        onUpdate(state.dataStores ?? {});
      } catch {
        // Network error — skip this tick, try again next interval
      }
      if (active) setTimeout(poll, intervalMs);
    };

    poll();

    return () => {
      active = false;
    };
  }

  /**
   * Get the grammar types and connection rules.
   */
  async grammar(): Promise<any> {
    const res = await fetch(`${this.baseUrl}/grammar`);

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Vict grammar failed (${res.status}): ${text}`);
    }

    return res.json();
  }

  /**
   * Get the parsed layout screens from the server.
   * Returns { screens: Screen[] } — empty array if no layout grammar.
   */
  async layout(): Promise<{ screens: any[] }> {
    const res = await fetch(`${this.baseUrl}/layout`);

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Vict layout failed (${res.status}): ${text}`);
    }

    return res.json();
  }

  /**
   * Resume a suspended gate node.
   */
  async resume(gateId: string, payload?: any): Promise<any> {
    const res = await fetch(`${this.baseUrl}/resume/${gateId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload ?? {}),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Vict resume failed (${res.status}): ${text}`);
    }

    return res.json();
  }
}
