<!--
  ItemPanel.svelte — The universal panel
  Renders RenderableItem[] vertically. Optional collapse (ResizeObserver → rotated label).
  Optional input bar (when inputIds is non-empty). Scroll behavior from area's scroll property.
-->
<script lang="ts">
  import type { RenderableItem } from '@vict/lang-space';

  interface Props {
    items: RenderableItem[];
    areaName?: string;
    collapsible?: boolean;
    scroll?: boolean;
    getStoreData?: () => Record<string, any[]>;
    inject?: (sourceId: string, payload: any) => void;
    inputIds?: string[];
    collapsed?: boolean;
    onToggle?: () => void;
    renderItem?: (item: RenderableItem, ctx: any) => any;
  }

  let {
    items = [],
    areaName = '',
    collapsible = false,
    scroll = true,
    getStoreData = () => ({}),
    inject = () => {},
    inputIds = [],
    collapsed = false,
    onToggle,
    renderItem,
  }: Props = $props();

  let inputValue = $state('');
  let containerEl: HTMLElement | undefined = $state();

  function handleInputSubmit(e: Event) {
    e.preventDefault();
    if (!inputValue.trim() || !inject) return;

    // Inject into all source IDs
    for (const id of inputIds) {
      inject(id, { text: inputValue.trim() });
    }
    inputValue = '';
  }

  function handleToggle() {
    onToggle?.();
  }
</script>

<div
  class="vict-panel vict-item-panel"
  class:collapsed
  class:scrollable={scroll}
  bind:this={containerEl}
>
  {#if collapsed && collapsible}
    <button class="collapse-toggle" onclick={handleToggle}>
      <span class="collapse-label">{areaName}</span>
    </button>
  {:else}
    <div class="panel-content">
      {#each items as item, i}
        {@render renderItem ? renderItem(item, { getStoreData, inject }) : null}
      {/each}
    </div>

    {#if inputIds.length > 0}
      <form class="input-bar" onsubmit={handleInputSubmit}>
        <input
          type="text"
          bind:value={inputValue}
          placeholder="Type and press Enter..."
        />
      </form>
    {/if}
  {/if}
</div>

<style>
  .vict-item-panel {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }
  .scrollable .panel-content {
    overflow-y: auto;
    flex: 1;
  }
  .panel-content {
    padding: 8px;
  }
  .collapsed {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .collapse-toggle {
    background: none;
    border: none;
    cursor: pointer;
    padding: 4px;
  }
  .collapse-label {
    writing-mode: vertical-lr;
    text-orientation: mixed;
    font-size: 12px;
    opacity: 0.7;
  }
  .input-bar {
    padding: 8px;
    border-top: 1px solid #333;
  }
  .input-bar input {
    width: 100%;
    padding: 6px 8px;
    border: 1px solid #444;
    border-radius: 4px;
    background: #1a1a1a;
    color: #eee;
  }
</style>
