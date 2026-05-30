<!--
  TabbedPanel.svelte — Tab bar + active tab content

  Props:
  - items: RenderableItem[] — the area's items (includes tab-bar items)
  - areaName: string — panel name for callbacks
  - scroll: boolean — whether content scrolls
  - getStoreData: () => Record<string, any[]>
  - inject: (inputId, payload) => void
  - inputIds: string[]
  - renderItem?: RenderItemOverride
-->
<script>
  import { renderItems } from '../item-renderer.ts';
  import { getPanelCallbacks } from '../adapter.ts';

  let { items = [], areaName, scroll = true,
         getStoreData, inject, inputIds = [], renderItem } = $props();

  const callbacks = $derived(getPanelCallbacks(areaName) ?? {});

  // Extract tabs and content items
  const nonTabItems = $derived(items.filter(i => i.kind !== 'tab-bar'));
  const tabBar = $derived(items.find(i => i.kind === 'tab-bar'));
  const renderedContent = $derived(renderItems(nonTabItems, renderItem));

  const tabs = $derived(tabBar?.tabs ?? []);
  let activeTab = $state(0);

  function switchTab(index) {
    activeTab = index;
  }
</script>

<div class="tabbed-panel">
  {#if tabs.length > 0}
    <div class="tab-bar">
      {#each tabs as tab, i}
        <button
          class="tab"
          class:active={i === activeTab}
          onclick={() => switchTab(i)}
        >
          {tab.label}
        </button>
      {/each}
    </div>
  {/if}

  <div class="tab-content" class:scrollable={scroll}>
    {#each renderedContent as desc, i}
      <div class="item" data-kind={desc.kind}>
        {desc.kind}: {JSON.stringify(desc.props)}
      </div>
    {/each}
  </div>
</div>

<style>
  .tabbed-panel {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  .tab-bar {
    display: flex;
    border-bottom: 1px solid var(--border);
    background: var(--bg-secondary);
  }
  .tab {
    padding: var(--spacing-sm) var(--spacing-md);
    background: none;
    border: none;
    color: var(--text-secondary);
    cursor: pointer;
    font-size: 13px;
    border-bottom: 2px solid transparent;
  }
  .tab.active {
    color: var(--text-primary);
    border-bottom-color: var(--accent);
  }
  .tab-content {
    flex: 1;
    padding: var(--spacing-xs);
  }
  .tab-content.scrollable {
    overflow-y: auto;
  }
  .item {
    padding: var(--spacing-xs) var(--spacing-sm);
    font-size: 13px;
    color: var(--text-secondary);
  }
</style>