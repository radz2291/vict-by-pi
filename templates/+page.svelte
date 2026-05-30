<script>
  import { bootVict, createAdapter } from '@vict/kit-svelte';
  import { createGridview } from 'dockview-core';

  let { data } = $props();
  let stores = $state({});
  let container;
  let adapter;
  let error;
  let booted = $state(false);

  async function boot() {
    try {
      error = undefined;

      const booted = await bootVict({
        appYaml: data.appYaml,
        grammars: data.grammars,
        layoutYaml: data.layoutYaml,
      });

      const { app, screens, renderer, engine, subscribe } = booted;

      // Subscribe to store updates for reactive panel data
      subscribe((updated) => { stores = updated; });

      // Create dockview grid
      const gridApi = createGridview(container, {
        components: {
          item: ItemPanel,
          tabbed: TabbedPanel,
          bar: BarPanel,
        },
      });

      // Create Vict adapter — resolves layout into dockview panels
      adapter = createAdapter({
        gridApi, engine, renderer, screens,
        initialScreen: screens[0].id,
        getStoreData: () => stores,
        inject: (id, payload) => app.execute(id, payload),
      });
      adapter.start();

      booted = true;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      console.error('Boot failed:', e);
    }
  }

  $effect(() => { if (container) boot(); });
</script>

{#if error}
  <div class="error-banner">
    <strong>Boot Error</strong>
    <p>{error}</p>
  </div>
{/if}

<div bind:this={container} class="vict-container" class:booted></div>

<style>
  .vict-container {
    width: 100vw;
    height: 100vh;
  }
  .vict-container:not(.booted) {
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0.5;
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
</style>