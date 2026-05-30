<!--
  Overlay.svelte — Overlay content with anchor positioning

  Props:
  - overlay: ResolvedOverlay
  - getStoreData: () => Record<string, any[]>
  - inject: (inputId, payload) => void
  - renderItem?: RenderItemOverride
-->
<script>
  import { renderItems } from '../item-renderer.ts';
  import type { ResolvedOverlay } from '@vict/lang-space';

  let { overlay, getStoreData, inject, renderItem } = $props();

  const renderedItems = $derived(renderItems(overlay.items ?? [], renderItem));

  const anchorClass = $derived(`anchor-${overlay.anchor ?? 'center'}`);
  const blocking = $derived(overlay.blocking ?? false);
</script>

{#if overlay.isOpen}
  <div class="overlay-backdrop" class:blocking on:click|stopPropagation>
    <div class="overlay-content {anchorClass}" style="width: {overlay.width ?? 400}px; height: {overlay.height ?? 'auto'}px;">
      {#each renderedItems as desc, i}
        <div class="overlay-item" data-kind={desc.kind}>
          {desc.kind}: {JSON.stringify(desc.props)}
        </div>
      {/each}
    </div>
  </div>
{/if}

<style>
  .overlay-backdrop {
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    z-index: 1000;
    pointer-events: auto;
  }
  .overlay-backdrop.blocking {
    background: rgba(0, 0, 0, 0.5);
  }
  .overlay-content {
    background: var(--bg-elevated);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: var(--spacing-md);
    overflow-y: auto;
  }
  .anchor-left { position: absolute; left: 0; top: 0; height: 100%; }
  .anchor-right { position: absolute; right: 0; top: 0; height: 100%; }
  .anchor-top { position: absolute; top: 0; left: 50%; transform: translateX(-50%); }
  .anchor-bottom { position: absolute; bottom: 0; left: 50%; transform: translateX(-50%); }
  .anchor-center { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); }
  .overlay-item {
    padding: var(--spacing-xs) var(--spacing-sm);
    font-size: 13px;
    color: var(--text-secondary);
  }
</style>