<script>
  // ============================================================
  // +page.svelte — Client-side Vict connection + dockview layout
  // ============================================================
  //
  // Two-server architecture:
  //   1. Vict CLI server (Node.js) — runs engine, grammars, stores
  //   2. SvelteKit dev server — renders this page in the browser
  //
  // This page uses connectVict() to talk to the Vict server.
  // It does NOT boot the engine. It does NOT parse YAML.

  import { connectVict, createAdapter, registerPanels } from '@vict/kit-svelte';

  let { data } = $props();

  // Configuration — override via env or props
  const VICT_SERVER = 'http://localhost:4321';

  let stores = $state({});
  let container;
  let adapter;
  let error;
  let connected = $state(false);

  async function init() {
    try {
      error = undefined;

      // Connect to the running Vict server
      const app = await connectVict({
        serverUrl: VICT_SERVER,
        screens: data.screens,
      });

      const { renderer, engine, execute, subscribe } = app;

      // Subscribe to store updates for reactive panel data
      subscribe((updated) => { stores = updated; });

      // Create dockview grid (lazy import — browser only)
      const { createGridview } = await import('dockview-core');
      const gridApi = createGridview(container, {
        components: registerPanels(),
      });

      // Create Vict adapter — resolves layout into dockview panels
      adapter = createAdapter({
        gridApi, engine, renderer, screens: data.screens,
        initialScreen: data.screens[0]?.id ?? 'main',
        getStoreData: () => stores,
        inject: (id, payload) => execute(id, payload),
      });
      adapter.start();

      connected = true;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      console.error('Connection failed:', e);
    }
  }

  $effect(() => { if (container && data.screens?.length) init(); });
</script>

{#if error}
  <div class="error-banner">
    <strong>Connection Error</strong>
    <p>{error}</p>
    <p class="hint">Make sure the Vict server is running: <code>npx tsx runtime/src/cli.ts ./app-dir --port=4321</code></p>
  </div>
{/if}

{#if !connected && !error}
  <div class="loading">
    <p>Connecting to Vict server at {VICT_SERVER}...</p>
  </div>
{/if}

<div bind:this={container} class="vict-container" class:connected></div>

<style>
  .vict-container {
    width: 100vw;
    height: 100vh;
  }
  .vict-container:not(.connected) {
    display: none;
  }
  .loading {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100vh;
    opacity: 0.6;
  }
  .error-banner {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    background: #7f1d1d;
    color: #fecaca;
    padding: 1rem;
    z-index: 9999;
  }
  .error-banner .hint {
    font-size: 0.875rem;
    opacity: 0.8;
    margin-top: 0.5rem;
  }
  .error-banner code {
    background: rgba(255,255,255,0.15);
    padding: 0.15rem 0.4rem;
    border-radius: 3px;
  }
</style>
