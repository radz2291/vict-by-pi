<!--
  OverlayHost.svelte — Manages multiple overlays for current screen
  Renders only overlays where isOpen === true.
  Re-renders on engine.onChange().
-->
<script lang="ts">
  import type { ResolvedOverlay, RenderableItem } from '@vict/lang-space';
  import type { Adapter } from '../adapter.js';
  import type { LayoutEngine, Renderer } from '@vict/lang-space';

  interface Props {
    adapter: Adapter;
    engine: LayoutEngine;
    getStoreData?: () => Record<string, any[]>;
    inject?: (sourceId: string, payload: any) => void;
    renderItem?: (item: RenderableItem, ctx: any) => any;
  }

  let {
    adapter,
    engine,
    getStoreData = () => ({}),
    inject = () => {},
    renderItem,
  }: Props = $props();

  // Track engine changes to re-render overlays
  let tick = $state(0);
  let unsub: (() => void) | undefined = $effect(() => {
    unsub = engine.onChange(() => {
      tick++;
    });
    return () => unsub?.();
  });

  let overlays = $derived(adapter.getOverlays());
</script>

<div class="vict-overlay-host">
  {#each overlays as overlay, i}
    {#if overlay.isOpen}
      <!-- svelte-ignore unused-export-let -->
      {@const _ = tick}
      <svelte:component
        this={undefined}
        <!-- Overlay is imported as a module, used directly -->
      />
      <!-- Inline overlay rendering -->
      <div class="vict-overlay-backdrop" class:blocking={overlay.blocking}>
        <div
          class="vict-overlay"
          class:anchor-{overlay.anchor}
          style:width={overlay.width ? `${overlay.width}px` : undefined}
        >
          <div class="overlay-content">
            {#each overlay.items as item}
              {@render renderItem ? renderItem(item, { getStoreData, inject, toggleOverlay: (id: string) => adapter.toggleOverlay(id) }) : null}
            {/each}
          </div>
        </div>
      </div>
    {/if}
  {/each}
</div>

<style>
  .vict-overlay-host {
    pointer-events: none;
  }
  .vict-overlay-host > * {
    pointer-events: auto;
  }
  .vict-overlay-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: flex;
    pointer-events: auto;
  }
  .blocking {
    background: rgba(0, 0, 0, 0.5);
  }
  .vict-overlay {
    background: #1e1e1e;
    border: 1px solid #333;
    padding: 16px;
  }
</style>
