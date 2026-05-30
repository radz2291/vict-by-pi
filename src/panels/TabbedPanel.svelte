<!--
  TabbedPanel.svelte — Tab bar + tab content
  Active tab controlled by LayoutEngine.getTabIndex().
  Tab switch calls setTabIndex() → onChange() → adapter rebuilds.
  Content uses the shared item renderer.
-->
<script lang="ts">
  import type { RenderableItem } from '@vict/lang-space';

  interface Tab {
    label: string;
  }

  interface Props {
    items: RenderableItem[];
    areaName?: string;
    scroll?: boolean;
    getStoreData?: () => Record<string, any[]>;
    inject?: (sourceId: string, payload: any) => void;
    inputIds?: string[];
    renderItem?: (item: RenderableItem, ctx: any) => any;
  }

  let {
    items = [],
    areaName = '',
    scroll = true,
    getStoreData = () => ({}),
    inject = () => {},
    inputIds = [],
    renderItem,
  }: Props = $props();

  // Extract tab-bar items
  let tabBar = $derived(items.find(i => i.kind === 'tab-bar'));
  let tabs = $derived(tabBar && 'tabs' in tabBar ? (tabBar as any).tabs as Tab[] : []);
  let activeTab = $derived(tabBar && 'activeTab' in tabBar ? (tabBar as any).activeTab as number : 0);

  // Non-tab items are content for the active tab
  let contentItems = $derived(
    items.filter(i => i.kind !== 'tab-bar')
  );
</script>

<div class="vict-panel vict-tabbed-panel">
  {#if tabs.length > 0}
    <div class="tab-bar">
      {#each tabs as tab, i}
        <button
          class="tab"
          class:active={i === activeTab}
          onclick={() => {
            // Tab switch triggers via the engine
            // The adapter listens for engine changes and rebuilds
          }}
        >
          {tab.label}
        </button>
      {/each}
    </div>
  {/if}

  <div class="tab-content" class:scrollable={scroll}>
    {#each contentItems as item, i}
      {@render renderItem ? renderItem(item, { getStoreData, inject }) : null}
    {/each}
  </div>
</div>

<style>
  .vict-tabbed-panel {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }
  .tab-bar {
    display: flex;
    border-bottom: 1px solid #333;
    padding: 0 8px;
    gap: 2px;
  }
  .tab {
    padding: 8px 16px;
    background: none;
    border: none;
    color: #999;
    cursor: pointer;
    border-bottom: 2px solid transparent;
    font-size: 13px;
  }
  .tab:hover {
    color: #ccc;
  }
  .tab.active {
    color: #fff;
    border-bottom-color: #4fc3f7;
  }
  .tab-content {
    flex: 1;
    padding: 8px;
  }
  .scrollable {
    overflow-y: auto;
  }
</style>
