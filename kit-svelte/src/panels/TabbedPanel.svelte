<!--
  TabbedPanel.svelte — Tab bar + active tab content

  Renders tab-bar items as clickable tabs, with the active tab's
  content displayed below. Other items (headings, sinks) flow
  normally alongside the tabs.
-->
<script>
  import { renderItems } from '../item-renderer.ts';
  import { getPanelCallbacks } from '../adapter.ts';

  let { items = [], areaName, scroll = true,
         getStoreData, inject, inputIds = [], renderItem } = $props();

  const callbacks = $derived(getPanelCallbacks(areaName) ?? {});
  const resolvedGetStoreData = $derived(getStoreData ?? callbacks.getStoreData ?? (() => ({})));
  const resolvedInject = $derived(inject ?? callbacks.inject ?? (() => {})));

  // Separate tab-bar from other items
  const tabBar = $derived(items.find(i => i.kind === 'tab-bar'));
  const nonTabItems = $derived(items.filter(i => i.kind !== 'tab-bar'));
  const renderedContent = $derived(renderItems(nonTabItems, renderItem));
  const storeData = $derived(resolvedGetStoreData?.() ?? {});

  const tabs = $derived(tabBar?.tabs ?? []);
  let activeTab = $state(0);
  let inputText = $state('');

  function switchTab(index) {
    activeTab = index;
  }

  function handleKeydown(e) {
    if (e.key === 'Enter' && !e.shiftKey && inputIds.length > 0) {
      e.preventDefault();
      const text = inputText.trim();
      if (text) {
        resolvedInject(inputIds[0], { text });
        inputText = '';
      }
    }
  }
</script>

<div class="tabbed-panel">
  <!-- Tab bar -->
  {#if tabs.length > 0}
    <div class="tab-bar">
      {#each tabs as tab, i}
        <button
          class="tab"
          class:active={i === activeTab}
          onclick={() => switchTab(i)}
        >
          {tab.label ?? tab}
        </button>
      {/each}
    </div>
  {/if}

  <!-- Content -->
  <div class="tab-content" class:scrollable={scroll}>
    {#each renderedContent as desc, i}
      {#if desc.kind === 'heading'}
        <div class="content-heading">{desc.props.text}</div>
      {:else if desc.kind === 'separator'}
        <div class="content-separator"></div>
      {:else if desc.kind === 'sink'}
        {@const sourceId = desc.props.source}
        {@const sourceItems = sourceId ? (storeData[sourceId] ?? []) : []}
        {#if sourceItems.length > 0}
          <div class="sink-items">
            {#each sourceItems as entry}
              <div class="sink-item">
                <div class="sink-text">{entry.text ?? JSON.stringify(entry)}</div>
              </div>
            {/each}
          </div>
        {:else}
          <div class="sink-empty">
            <span class="sink-id">{desc.props.pieceId ?? 'data'}</span>
          </div>
        {/if}
      {:else}
        <div class="content-fallback">{desc.kind}: {JSON.stringify(desc.props)}</div>
      {/if}
    {/each}
  </div>

  <!-- Input bar -->
  {#if inputIds.length > 0}
    <div class="input-bar">
      <div class="input-row">
        <input
          type="text"
          bind:value={inputText}
          placeholder="Type..."
          onkeydown={handleKeydown}
          class="input-field"
        />
        <button type="button" class="send-btn" onclick={() => {
          if (inputText.trim() && inputIds.length > 0) {
            resolvedInject(inputIds[0], { text: inputText.trim() });
            inputText = '';
          }
        }} aria-label="Send">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M6 1V11M1 6H11" stroke="white" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
    </div>
  {/if}
</div>

<style>
  .tabbed-panel {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--bg-primary, #0a0a0f);
  }

  .tab-bar {
    display: flex;
    border-bottom: 1px solid var(--border, rgba(255,255,255,0.08));
    background: var(--bg-secondary, #141420);
  }

  .tab {
    padding: 8px 16px;
    background: none;
    border: none;
    color: var(--text-secondary, #888);
    cursor: pointer;
    font-size: 13px;
    border-bottom: 2px solid transparent;
    transition: color 0.15s, border-color 0.15s;
  }

  .tab:hover {
    color: var(--text-primary, #e8e8f0);
  }

  .tab.active {
    color: var(--text-primary, #e8e8f0);
    border-bottom-color: var(--accent, #6366f1);
  }

  .tab-content {
    flex: 1;
    min-height: 0;
    padding: 8px 12px;
  }

  .tab-content.scrollable {
    overflow-y: auto;
  }

  .content-heading {
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-secondary, #888);
    font-weight: 500;
    margin-bottom: 4px;
  }

  .content-separator {
    border-top: 1px solid var(--border, rgba(255,255,255,0.08));
    margin: 8px 0;
  }

  .sink-items {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .sink-item {
    border-radius: 6px;
    background: var(--bg-secondary, #141420);
    padding: 8px 10px;
    font-size: 12px;
  }

  .sink-text {
    color: var(--text-primary, #e8e8f0);
  }

  .sink-empty {
    border-radius: 6px;
    background: var(--bg-secondary, #141420);
    padding: 6px 10px;
    font-size: 12px;
    color: var(--text-secondary, #888);
  }

  .sink-id {
    color: var(--text-primary, #e8e8f0);
    font-weight: 500;
  }

  .content-fallback {
    padding: 4px 8px;
    font-size: 13px;
    color: var(--text-secondary, #888);
  }

  .input-bar {
    padding: 8px 12px;
    border-top: 1px solid var(--border, rgba(255,255,255,0.08));
  }

  .input-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .input-field {
    flex: 1;
    padding: 6px 12px;
    border-radius: 6px;
    background: var(--bg-secondary, #141420);
    border: 1px solid var(--border, rgba(255,255,255,0.08));
    color: var(--text-primary, #e8e8f0);
    font-size: 12px;
    outline: none;
  }

  .input-field:focus {
    border-color: var(--accent, #6366f1);
  }

  .input-field::placeholder {
    color: var(--text-secondary, #888);
  }

  .send-btn {
    padding: 6px 8px;
    border-radius: 6px;
    background: var(--accent, #6366f1);
    border: none;
    color: white;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .send-btn:hover {
    background: var(--accent-hover, #5558e6);
  }
</style>