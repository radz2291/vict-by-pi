<!--
  Overlay.svelte — Slide-in overlay panel with backdrop

  Renders overlay content from LayoutEngine state. Supports
  left/right anchors, backdrop, close button, and slide-in
  animation. Ported from ara-studio's OverlayPanel.
-->
<script>
  import { renderItems } from '../item-renderer.ts';

  let { overlay, getStoreData, inject, renderItem, onClose } = $props();

  const renderedItems = $derived(renderItems(overlay.items ?? [], renderItem));
  const storeData = $derived(getStoreData?.() ?? {});

  const anchorClass = $derived(`anchor-${overlay.anchor ?? 'right'}`);
  const blocking = $derived(overlay.blocking ?? true);
  const width = $derived(overlay.width ?? 320);
  const displayLabel = $derived(overlay.label ?? overlay.id);
</script>

{#if overlay.isOpen}
  <!-- Backdrop -->
  {#if blocking !== false}
    <div class="overlay-backdrop" onclick={onClose}></div>
  {/if}

  <!-- Panel -->
  <div class="overlay-panel {anchorClass}" style="width: {width}px;">
    <!-- Header -->
    <div class="overlay-header">
      <span class="overlay-label">{displayLabel}</span>
      <button type="button" class="overlay-close" onclick={onClose} aria-label="Close overlay">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M4 4L10 10M10 4L4 10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
      </button>
    </div>

    <!-- Content -->
    <div class="overlay-content">
      {#each renderedItems as desc, i}
        {#if desc.kind === 'heading'}
          <div class="overlay-heading">{desc.props.text}</div>
        {:else if desc.kind === 'separator'}
          <div class="overlay-separator"></div>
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
        {:else if desc.kind === 'overlay-trigger'}
          <div class="overlay-trigger-text">{desc.props.label ?? 'Open'}</div>
        {:else}
          <div class="overlay-fallback">{desc.kind}: {JSON.stringify(desc.props)}</div>
        {/if}
      {/each}
    </div>
  </div>
{/if}

<style>
  .overlay-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.4);
    z-index: 999;
    animation: fadeIn 0.15s ease;
  }

  .overlay-panel {
    position: fixed;
    top: 0;
    bottom: 0;
    z-index: 1000;
    background: var(--bg-primary, #0a0a0f);
    border-right: 1px solid var(--border, rgba(255,255,255,0.08));
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .anchor-left {
    left: 0;
    animation: slideInLeft 0.2s ease;
  }

  .anchor-right {
    right: 0;
    animation: slideInRight 0.2s ease;
    border-right: none;
    border-left: 1px solid var(--border, rgba(255,255,255,0.08));
  }

  .anchor-center {
    top: 50%;
    bottom: auto;
    left: 50%;
    transform: translate(-50%, -50%);
    border-radius: 8px;
    height: auto;
    max-height: 80vh;
    animation: fadeIn 0.15s ease;
  }

  .overlay-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 44px;
    min-height: 44px;
    padding: 0 16px;
    border-bottom: 1px solid var(--border, rgba(255,255,255,0.08));
  }

  .overlay-label {
    font-size: 13px;
    font-weight: 500;
    color: var(--text-primary, #e8e8f0);
  }

  .overlay-close {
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

  .overlay-close:hover {
    background: var(--bg-tertiary, #1a1a24);
    color: var(--text-primary, #e8e8f0);
  }

  .overlay-content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 12px 16px;
  }

  .overlay-heading {
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-secondary, #888);
    font-weight: 500;
    margin-bottom: 4px;
  }

  .overlay-separator {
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

  .overlay-trigger-text {
    font-size: 12px;
    color: var(--accent, #6366f1);
    cursor: pointer;
  }

  .overlay-fallback {
    padding: 4px 8px;
    font-size: 13px;
    color: var(--text-secondary, #888);
  }

  @keyframes slideInLeft {
    from { transform: translateX(-100%); }
    to { transform: translateX(0); }
  }

  @keyframes slideInRight {
    from { transform: translateX(100%); }
    to { transform: translateX(0); }
  }

  @keyframes fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
  }
</style>