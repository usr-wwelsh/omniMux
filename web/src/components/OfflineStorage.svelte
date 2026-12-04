<script lang="ts">
  import { listTracks, usedBytes, clearAll } from '#lib/offlineStore';
  import { formatBytes } from '#lib/formatBytes';

  let count = $state(0);
  let bytes = $state(0);
  let loaded = $state(false);
  let confirming = $state(false);
  let busy = $state(false);

  $effect(() => {
    refresh();
  });

  async function refresh() {
    try {
      [count, bytes] = [(await listTracks()).length, await usedBytes()];
    } catch {
      [count, bytes] = [0, 0];
    }
    loaded = true;
  }

  async function removeAll() {
    busy = true;
    try {
      await clearAll();
    } finally {
      busy = false;
      confirming = false;
    }
    await refresh();
  }
</script>

<section class="settings-section">
  <h2 class="section-title">Offline Storage</h2>
  {#if loaded}
    {#if count === 0}
      <p class="info-note">Nothing saved on this device. Open an album and choose "Save offline".</p>
    {:else}
      <p class="info-note">
        {count} track{count !== 1 ? 's' : ''} saved &middot; {formatBytes(bytes)}.
        <a href="/offline">Manage</a>
      </p>
      <div class="row">
        {#if confirming}
          <button class="action-btn" onclick={removeAll} disabled={busy}>Confirm remove</button>
          <button class="action-btn" onclick={() => (confirming = false)} disabled={busy}>Keep</button>
        {:else}
          <button class="action-btn" onclick={() => (confirming = true)}>Remove all</button>
        {/if}
      </div>
    {/if}
  {/if}
</section>

<style>
  .settings-section { margin-bottom: 40px; }
  .section-title {
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.8px;
    color: var(--text-subdued);
    margin-bottom: 16px;
  }
  .info-note {
    font-size: 13px;
    line-height: 1.6;
    color: var(--text-secondary);
    max-width: 620px;
    margin-bottom: 12px;
  }
  .row { display: flex; gap: 8px; }
  .action-btn {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-primary);
    padding: 8px 16px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--bg-elevated);
    cursor: pointer;
    transition: border-color 0.15s;
  }
  .action-btn:hover:not(:disabled) { border-color: var(--accent); }
  .action-btn:disabled { opacity: 0.5; cursor: default; }
</style>
