<!--
  BarPanel.svelte — Horizontal strip for sticky bars and fixed-height areas

  Props:
  - items: RenderableItem[]
  - areaName: string
-->
<script>
  import { renderItems } from '../item-renderer.ts';

  let { items = [], areaName } = $props();

  const renderedItems = $derived(renderItems(items));
</script>

<div class="bar-panel">
  {#each renderedItems as desc, i}
    <div class="bar-item" data-kind={desc.kind}>
      {desc.kind}: {JSON.stringify(desc.props)}
    </div>
  {/each}
</div>

<style>
  .bar-panel {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: var(--spacing-sm);
    padding: var(--spacing-xs) var(--spacing-sm);
    overflow-x: auto;
    overflow-y: hidden;
  }
  .bar-item {
    font-size: 13px;
    color: var(--text-secondary);
    white-space: nowrap;
  }
</style>