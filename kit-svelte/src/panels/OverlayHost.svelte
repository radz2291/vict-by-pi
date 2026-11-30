<!--
  OverlayHost.svelte — Overlay stacking manager

  Renders all open overlays for the current screen, stacking
  them in order. The adapter manages which overlays are open
  via LayoutEngine state.

  Props:
  - adapter: Adapter — the layout adapter
  - engine: LayoutEngine — for checking overlay state
  - getStoreData: () => Record<string, any[]>
  - inject: (inputId, payload) => void
  - renderItem?: RenderItemOverride
-->
<script>
  import Overlay from './Overlay.svelte';
  import type { Adapter } from '../adapter.ts';
  import type { LayoutEngine } from '@vict/lang-space';

  let { adapter, engine, getStoreData, inject, renderItem } = $props();

  // Get overlays that are currently open
  const openOverlays = $derived(
    (adapter.getOverlays?.() ?? []).filter(o => o.isOpen)
  );

  function handleClose(overlayId) {
    adapter.toggleOverlay(overlayId);
  }
</script>

<div class="overlay-host">
  {#each openOverlays as overlay (overlay.id)}
    <Overlay
      {overlay}
      {getStoreData}
      {inject}
      {renderItem}
      onClose={() => handleClose(overlay.id)}
    />
  {/each}
</div>

<style>
  .overlay-host {
    position: fixed;
    top: 0;
    left: 0;
    width: 0;
    height: 0;
    pointer-events: none;
    z-index: 9999;
  }
</style>