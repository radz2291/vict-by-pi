<!--
  Overlay.svelte — Overlay content with anchor-based positioning
  Blocking overlays show backdrop. Content uses shared item renderer.
-->
<script lang="ts">
  import type { ResolvedOverlay, RenderableItem } from '@vict/lang-space';

  interface Props {
    overlay: ResolvedOverlay;
    getStoreData?: () => Record<string, any[]>;
    inject?: (sourceId: string, payload: any) => void;
    renderItem?: (item: RenderableItem, ctx: any) => any;
    onClose?: () => void;
  }

  let {
    overlay,
    getStoreData = () => ({}),
    inject = () => {},
    renderItem,
    onClose,
  }: Props = $props();

  function handleBackdropClick() {
    if (!overlay.blocking) {
      onClose?.();
    }
  }
</script>

{#if overlay.isOpen}
  <div class="vict-overlay-backdrop" class:blocking={overlay.blocking} onclick={handleBackdropClick}>
    <div
      class="vict-overlay"
      class:anchor-left={overlay.anchor === 'left'}
      class:anchor-right={overlay.anchor === 'right'}
      class:anchor-top={overlay.anchor === 'top'}
      class:anchor-bottom={overlay.anchor === 'bottom'}
      class:anchor-center={overlay.anchor === 'center'}
      style:width={overlay.width ? `${overlay.width}px` : undefined}
      style:max-height={overlay.height ? `${overlay.height}px` : undefined}
    >
      <div class="overlay-content" class:scrollable={overlay.scroll}>
        {#each overlay.items as item, i}
          {@render renderItem ? renderItem(item, { getStoreData, inject }) : null}
        {/each}
      </div>
    </div>
  </div>
{/if}

<style>
  .vict-overlay-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: flex;
  }
  .blocking {
    background: rgba(0, 0, 0, 0.5);
  }
  .anchor-left {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
  }
  .anchor-right {
    position: absolute;
    right: 0;
    top: 0;
    bottom: 0;
  }
  .anchor-top {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
  }
  .anchor-bottom {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
  }
  .anchor-center {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
  }
  .vict-overlay {
    background: #1e1e1e;
    border: 1px solid #333;
    display: flex;
    flex-direction: column;
  }
  .overlay-content {
    padding: 16px;
    flex: 1;
  }
  .scrollable {
    overflow-y: auto;
  }
</style>
