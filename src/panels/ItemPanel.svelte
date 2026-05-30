<!--
  ItemPanel.svelte — Vertical items with optional collapse and input bar

  Props:
  - items: RenderableItem[] — the area's items
  - areaName: string — panel name for callbacks
  - collapsible: boolean — whether this panel supports collapse
  - scroll: boolean — whether content scrolls
  - getStoreData: () => Record<string, any[]> — store data accessor
  - inject: (inputId, payload) => void — inject into a source
  - inputIds: string[] — source IDs with input capability
  - renderItem?: RenderItemOverride — custom rendering overrides
-->
<script>
  import { renderItems } from '../item-renderer.ts';
  import { getPanelCallbacks } from '../adapter.ts';

  let { items = [], areaName, collapsible = false, scroll = true,
         getStoreData, inject, inputIds = [], renderItem } = $props();

  let collapsed = $state(false);
  let container;

  // Look up callbacks registered by the adapter
  const callbacks = $derived(getPanelCallbacks(areaName) ?? {});

  const resolvedGetStoreData = $derived(getStoreData ?? callbacks.getStoreData ?? (() => ({})));
  const resolvedInject = $derived(inject ?? callbacks.inject ?? (() => {}));
  const onToggle = $derived(callbacks.onToggle);

  const renderedItems = $derived(renderItems(items, renderItem));

  function toggle() {
    if (onToggle) {
      onToggle();
    } else {
      collapsed = !collapsed;
    }
  }

  // If collapsible, observe size for auto-collapse
  $effect(() => {
    if (!collapsible || !container) return;
    // The adapter handles collapse via engine state
    // This effect just syncs the local collapsed state
  });
</script>

<div class="item-panel" class:collapsed class:scrollable={scroll} bind:this={container}>
  {#if collapsible}
    <button class="collapse-toggle" onclick={toggle}>
      {collapsed ? '▶' : '◀'}
    </button>
  {/if}

  <div class="items">
    {#each renderedItems as desc, i}
      <div class="item" data-kind={desc.kind}>
        {desc.kind}: {JSON.stringify(desc.props)}
      </div>
    {/each}
  </div>

  {#if inputIds.length > 0}
    <div class="input-bar">
      {#each inputIds as id}
        <form onsubmit={(e) => { e.preventDefault(); resolvedInject(id, {}); }}>
          <input name={id} placeholder={id} />
          <button type="submit">→</button>
        </form>
      {/each}
    </div>
  {/if}
</div>

<style>
  .item-panel {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }
  .item-panel.scrollable .items {
    overflow-y: auto;
  }
  .collapse-toggle {
    background: none;
    border: none;
    color: var(--text-secondary);
    cursor: pointer;
    padding: 2px 6px;
    font-size: 12px;
  }
  .items {
    flex: 1;
    padding: var(--spacing-xs);
  }
  .item {
    padding: var(--spacing-xs) var(--spacing-sm);
    font-size: 13px;
    color: var(--text-secondary);
  }
  .input-bar {
    padding: var(--spacing-sm);
    border-top: 1px solid var(--border);
  }
  .input-bar form {
    display: flex;
    gap: var(--spacing-xs);
  }
  .input-bar input {
    flex: 1;
    background: var(--bg-tertiary);
    border: 1px solid var(--border);
    color: var(--text-primary);
    padding: var(--spacing-xs) var(--spacing-sm);
    border-radius: var(--radius-sm);
  }
  .input-bar button {
    background: var(--accent);
    border: none;
    color: white;
    padding: var(--spacing-xs) var(--spacing-sm);
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
</style>