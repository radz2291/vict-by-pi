<!--
  BarPanel.svelte — Horizontal strip of collapsible tool cards

  Renders each sink item as a colored card with title, collapse/expand,
  and data from stores. Ported from ara-studio's StripPanel.
-->
<script>
  import { renderItems } from '../item-renderer.ts';
  import { getPanelCallbacks } from '../adapter.ts';

  let { items = [], areaName } = $props();

  const callbacks = $derived(getPanelCallbacks(areaName) ?? {});
  const resolvedGetStoreData = $derived(callbacks.getStoreData ?? (() => ({})));

  // Card color palette for visual distinction
  const cardColors = ['#3b82f6', '#8b5cf6', '#f59e0b', '#22c55e', '#ef4444', '#06b6d4'];

  // Derive label from area name
  const label = $derived(
    (areaName ?? 'Bar')
      .split('-')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ')
  );

  const renderedItems = $derived(renderItems(items));
  const storeData = $derived(resolvedGetStoreData?.() ?? {});

  // Build cards from sink items
  const cards = $derived(
    renderedItems
      .filter(desc => desc.kind === 'sink')
      .map((desc, i) => ({
        id: desc.props.pieceId ?? `card-${i}`,
        title: (desc.props.pieceId ?? '').replace(/-/g, ' ').toUpperCase(),
        color: cardColors[i % cardColors.length],
        source: desc.props.source,
      }))
  );

  let collapsed = $state(new Set());

  function toggleCard(id) {
    if (collapsed.has(id)) {
      collapsed.delete(id);
    } else {
      collapsed.add(id);
    }
    collapsed = new Set(collapsed);
  }
</script>

<div class="bar-panel">
  {#if cards.length === 0}
    <div class="bar-label">{label}</div>
  {/if}

  {#each cards as card (card.id)}
    {#if collapsed.has(card.id)}
      <!-- Collapsed — thin strip with color indicator -->
      <button
        type="button"
        class="card-collapsed"
        style="border-top-color: {card.color}"
        onclick={() => toggleCard(card.id)}
        title="Expand {card.title}"
      >
        <span class="card-collapsed-title">{card.title.slice(0, 12)}</span>
      </button>
    {:else}
      <!-- Expanded card -->
      <div class="card-expanded" style="border-top-color: {card.color}">
        <!-- Header -->
        <div class="card-header">
          <span class="card-title">{card.title}</span>
          <button
            type="button"
            class="card-collapse-btn"
            onclick={() => toggleCard(card.id)}
            title="Collapse {card.title}"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
              <path d="M7 1L3 5L7 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
        </div>
        <!-- Content — show store data if available -->
        <div class="card-content">
          {@const data = card.source ? (storeData[card.source] ?? []) : []}
          {#if data.length > 0}
            <div class="card-data">
              {#each data.slice(0, 3) as entry}
                <div class="card-data-item">{entry.text ?? JSON.stringify(entry)}</div>
              {/each}
              {#if data.length > 3}
                <div class="card-data-more">+{data.length - 3} more</div>
              {/if}
            </div>
          {:else}
            <div class="card-placeholder">{card.id}</div>
          {/if}
        </div>
      </div>
    {/if}
  {/each}
</div>

<style>
  .bar-panel {
    display: flex;
    align-items: stretch;
    height: 100%;
    overflow-x: auto;
    overflow-y: hidden;
    gap: 1px;
    background: var(--bg-primary, #0a0a0f);
  }

  .bar-label {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 1;
    font-size: 10px;
    color: var(--text-secondary, #888);
  }

  /* Collapsed card */
  .card-collapsed {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 32px;
    min-width: 32px;
    background: var(--bg-secondary, #141420);
    border-top: 2px solid;
    cursor: pointer;
    border: none;
    border-top: 2px solid;
    transition: background 0.15s;
  }

  .card-collapsed:hover {
    background: var(--bg-tertiary, #1a1a24);
  }

  .card-collapsed-title {
    font-size: 10px;
    font-weight: 500;
    color: var(--text-secondary, #888);
    white-space: nowrap;
    writing-mode: vertical-rl;
    transform: rotate(180deg);
  }

  /* Expanded card */
  .card-expanded {
    display: flex;
    flex-direction: column;
    width: 160px;
    min-width: 140px;
    background: var(--bg-secondary, #141420);
    border-top: 2px solid;
  }

  .card-header {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 32px;
    min-height: 32px;
    padding: 0 8px;
    border-bottom: 1px solid var(--border, rgba(255,255,255,0.08));
  }

  .card-title {
    font-size: 10px;
    font-weight: 500;
    color: var(--text-secondary, #888);
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .card-collapse-btn {
    background: none;
    border: none;
    color: var(--text-secondary, #888);
    cursor: pointer;
    padding: 2px;
    display: flex;
    align-items: center;
    transition: color 0.15s, background 0.15s;
    border-radius: 4px;
  }

  .card-collapse-btn:hover {
    background: var(--bg-tertiary, #1a1a24);
    color: var(--text-primary, #e8e8f0);
  }

  .card-content {
    flex: 1;
    overflow-y: auto;
    padding: 6px 8px;
  }

  .card-data {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .card-data-item {
    font-size: 11px;
    color: var(--text-primary, #e8e8f0);
    padding: 3px 6px;
    background: var(--bg-tertiary, #1a1a24);
    border-radius: 4px;
  }

  .card-data-more {
    font-size: 10px;
    color: var(--text-secondary, #888);
    padding: 2px 6px;
  }

  .card-placeholder {
    font-size: 10px;
    color: var(--text-secondary, #888);
  }
</style>