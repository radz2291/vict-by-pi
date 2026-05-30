<script>
  // ============================================================
  // +page.svelte — Client-side Vict connection + dockview layout
  // ============================================================
  //
  // Two-server architecture:
  //   1. Vict CLI server (Node.js) — runs engine, grammars, stores
  //   2. SvelteKit dev server — renders this page in the browser
  //
  // This page connects to the Vict server via connectVict().
  // Layout screens are fetched from the server (/layout endpoint).
  // All Vict imports are dynamic (inside onMount) to avoid SSR issues.

  import { onMount } from 'svelte';

  let container;
  let error = $state('');
  let connected = $state(false);
  let statusMessage = $state('Loading layout...');

  onMount(async () => {
    try {
      // Import Vict libraries dynamically — all browser-only
      statusMessage = 'Connecting to Vict server...';
      const { connectVict, createAdapter } = await import('@vict/kit-svelte');
      const { createGridview } = await import('dockview-core');

      // Connect to the running Vict server
      // connectVict fetches /layout and /state from the server
      const app = await connectVict({
        serverUrl: 'http://localhost:4321',
      });

      const { renderer, engine, screens, execute, subscribe } = app;

      // Subscribe to store updates
      let stores = {};
      subscribe((updated) => { stores = updated; });

      // Create dockview grid
      const gridApi = createGridview(container, {
        components: {
          item: 'item',
          tabbed: 'tabbed',
          bar: 'bar',
        },
      });

      // Create Vict adapter
      const adapter = createAdapter({
        gridApi,
        engine,
        renderer,
        screens,
        initialScreen: screens[0]?.id ?? 'main',
        getStoreData: () => stores,
        inject: (id, payload) => execute(id, payload),
      });

      adapter.start();
      connected = true;

    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      console.error('Connection failed:', e);
    }
  });
</script>

{#if error}
  <div class="error-banner">
    <strong>Connection Error</strong>
    <p>{error}</p>
    <p class="hint">Make sure the Vict server is running: <code>npx tsx runtime/src/cli.ts ./my-app --port=4321</code></p>
  </div>
{:else if !connected}
  <div class="loading">
    <p>{statusMessage}</p>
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
    color: #e8e8f0;
    background: #0a0a0f;
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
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