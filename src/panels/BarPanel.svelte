<!--
  BarPanel.svelte — Horizontal strip
  Items rendered inline horizontally. No collapse, no scroll, no input.
  Used for sticky top/bottom bars.
-->
<script lang="ts">
  import type { RenderableItem } from '@vict/lang-space';

  interface Props {
    items: RenderableItem[];
    areaName?: string;
    renderItem?: (item: RenderableItem, ctx: any) => any;
  }

  let {
    items = [],
    areaName = '',
    renderItem,
  }: Props = $props();
</script>

<div class="vict-panel vict-bar-panel">
  {#each items as item, i}
    {@render renderItem ? renderItem(item, { getStoreData: () => ({}), inject: () => {} }) : null}
  {/each}
</div>

<style>
  .vict-bar-panel {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 6px 12px;
    height: 100%;
    overflow: hidden;
  }
</style>
