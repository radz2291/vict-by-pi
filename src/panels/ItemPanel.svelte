<!--
  ItemPanel.svelte — Vertical items with collapse and data binding

  Renders area items as real UI: headings, separators, data items
  from stores, and input bars for source pieces. Ported from
  ara-studio's SidePanel with adaptations for the two-server
  architecture.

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

  // Look up callbacks registered by the adapter
  const callbacks = $derived(getPanelCallbacks(areaName) ?? {});
  const resolvedGetStoreData = $derived(getStoreData ?? callbacks.getStoreData ?? (() => ({})));
  const resolvedInject = $derived(inject ?? callbacks.inject ?? (() => {}));
  const onToggle = $derived(callbacks.onToggle);

  // Derive label from area name: 'agent-panel' → 'Agent Panel'
  const label = $derived(
    (areaName ?? 'Panel')
      .split('-')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ')
  );

  const renderedItems = $derived(renderItems(items, renderItem));

  // Get live data for rendering output items
  const storeData = $derived(resolvedGetStoreData?.() ?? {});

  // Input state
  let inputText = $state('');

  function handleSend() {
    const text = inputText.trim();
    if (!text) return;
    const firstInputId = inputIds[0];
    if (firstInputId) {
      resolvedInject(firstInputId, { text });
      inputText = '';
    }
  }

  function handleKeydown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  function toggle() {
    if (onToggle) {
      onToggle();
    }
  }
</script>

<div class="item-panel" class:scrollable={scroll}>
  <!-- Header -->
  <div class="panel-header">
    <span class="panel-label">{label}</span>
    {#if collapsible}
      <button type="button" class="collapse-btn" onclick={toggle} title="Collapse {label}" aria-label="Collapse {label}">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M9 3L5 7L9 11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
    {/if}
  </div>

  <!-- Content -->
  <div class="panel-content" class:scrollable={scroll}>
    {#each renderedItems as desc, i}
      {#if desc.kind === 'heading'}
        <div class="item-heading">{desc.props.text}</div>
      {:else if desc.kind === 'separator'}
        <div class="item-separator"></div>
      {:else if desc.kind === 'sink'}
        {@const sourceId = desc.props.source}
        {@const sourceItems = sourceId ? (storeData[sourceId] ?? []) : []}
        {#if sourceItems.length > 0}
          <!-- Live data from store -->
          <div class="sink-items">
            {#each sourceItems as entry}
              <div class="sink-item">
                <div class="sink-text">{entry.text ?? JSON.stringify(entry)}</div>
                {#if entry.timestamp}
                  <div class="sink-time">{new Date(entry.timestamp).toLocaleTimeString()}</div>
                {/if}
              </div>
            {/each}
          </div>
        {:else}
          <!-- No data yet — show piece ID as placeholder -->
          <div class="sink-empty">
            <span class="sink-id">{desc.props.pieceId ?? 'data'}</span>
          </div>
        {/if}
      {:else if desc.kind === 'variant-switcher'}
        <div class="variant-switcher">
          {#each (desc.props.variants ?? []) as variant, vi}
            <button class="variant-btn" class:active={variant === desc.props.active}>
              {variant}
            </button>
          {/each}
        </div>
      {:else if desc.kind === 'overlay-trigger'}
        <button class="overlay-trigger-btn" onclick={() => callbacks.toggleOverlay?.(desc.props.overlayId)}>
          {desc.props.label ?? 'Open'}
        </button>
      {:else}
        <!-- Unknown kind — render as text -->
        <div class="item-fallback">{desc.kind}: {JSON.stringify(desc.props)}</div>
      {/if}
    {/each}
  </div>

  <!-- Input bar — shown when area contains inputs -->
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
        <button type="button" class="send-btn" onclick={handleSend} aria-label="Send">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M6 1V11M1 6H11" stroke="white" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
    </div>
  {/if}
</div>

<style>
  .item-panel {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--bg-primary, #0a0a0f);
    overflow: hidden;
  }

  .panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 36px;
    min-height: 36px;
    padding: 0 12px;
    border-bottom: 1px solid var(--border, rgba(255,255,255,0.08));
  }

  .panel-label {
    font-size: 12px;
    font-weight: 500;
    color: var(--text-primary, #e8e8f0);
  }

  .collapse-btn {
    background: none;
    border: none;
    color: var(--text-secondary, #888);
    cursor: pointer;
    padding: 4px;
    border-radius: 4px;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: color 0.15s, background 0.15s;
  }

  .collapse-btn:hover {
    background: var(--bg-tertiary, #1a1a24);
    color: var(--text-primary, #e8e8f0);
  }

  .panel-content {
    flex: 1;
    min-height: 0;
    padding: 8px 12px;
    overflow-y: auto;
  }

  .panel-content:not(.scrollable) {
    overflow-y: hidden;
  }

  /* Items */
  .item-heading {
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-secondary, #888);
    font-weight: 500;
    margin-bottom: 4px;
  }

  .item-separator {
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

  .sink-time {
    font-size: 10px;
    color: var(--text-secondary, #888);
    margin-top: 2px;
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

  .variant-switcher {
    display: flex;
    gap: 4px;
    margin: 4px 0;
  }

  .variant-btn {
    font-size: 11px;
    padding: 4px 8px;
    border-radius: 4px;
    background: var(--bg-secondary, #141420);
    border: 1px solid var(--border, rgba(255,255,255,0.08));
    color: var(--text-secondary, #888);
    cursor: pointer;
  }

  .variant-btn.active {
    background: var(--accent, #6366f1);
    color: white;
    border-color: var(--accent, #6366f1);
  }

  .overlay-trigger-btn {
    font-size: 12px;
    padding: 6px 12px;
    border-radius: 4px;
    background: var(--bg-secondary, #141420);
    border: 1px solid var(--border, rgba(255,255,255,0.08));
    color: var(--text-primary, #e8e8f0);
    cursor: pointer;
    transition: background 0.15s;
  }

  .overlay-trigger-btn:hover {
    background: var(--bg-tertiary, #1a1a24);
  }

  .item-fallback {
    padding: 4px 8px;
    font-size: 13px;
    color: var(--text-secondary, #888);
  }

  /* Input bar */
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
    transition: background 0.15s;
  }

  .send-btn:hover {
    background: var(--accent-hover, #5558e6);
  }
</style>