<script lang="ts">
  import { listTracks, deleteTrack, offlineMedia, usedBytes } from '#lib/offlineStore';
  import { groupByAlbum, toSong, type OfflineAlbum } from '#lib/offlineLibrary';
  import { formatBytes } from '#lib/formatBytes';
  import { online } from '#lib/stores/online';
  import TrackList from '../../components/TrackList.svelte';

  let albums = $state<OfflineAlbum[]>([]);
  let covers = $state<Record<string, string>>({});
  let total = $state(0);
  let loading = $state(true);
  let removing = $state<OfflineAlbum | null>(null);

  $effect(() => {
    load();
  });

  async function load() {
    try {
      const tracks = await listTracks();
      albums = groupByAlbum(tracks);
      total = await usedBytes();
      const entries = await Promise.all(
        albums.map(async (a) => [a.albumId, (await offlineMedia(a.tracks[0].id))?.coverUrl] as const),
      );
      covers = Object.fromEntries(entries.filter((e): e is [string, string] => !!e[1]));
    } catch {
      albums = [];
    } finally {
      loading = false;
    }
  }

  async function confirmRemove() {
    const a = removing;
    if (!a) return;
    for (const t of a.tracks) await deleteTrack(t.id);
    removing = null;
    await load();
  }
</script>

<div class="offline">
  <div class="page-header">
    <div>
      <h1 class="page-title">Offline</h1>
      <p class="page-sub">
        {#if albums.length}{formatBytes(total)} saved on this device{:else}Saved on this device{/if}
        {#if !$online} · you're offline{/if}
      </p>
    </div>
  </div>

  {#if loading}
    <p class="status-text">Loading...</p>
  {:else if albums.length === 0}
    <div class="empty-state">
      <h2>Nothing saved yet</h2>
      <p>Open an album and choose "Save offline" to keep it playable without a connection.</p>
    </div>
  {:else}
    {#each albums as a (a.albumId)}
      <section class="album">
        <div class="album-head">
          {#if covers[a.albumId]}
            <img class="cover" src={covers[a.albumId]} alt={a.album} />
          {:else}
            <div class="cover placeholder"></div>
          {/if}
          <div class="album-text">
            <h2 class="album-name">{a.album}</h2>
            <p class="album-sub">{a.artist} &middot; {a.tracks.length} track{a.tracks.length !== 1 ? 's' : ''} &middot; {formatBytes(a.bytes)}</p>
          </div>
          <button class="remove-btn" onclick={() => (removing = a)}>Remove</button>
        </div>
        <TrackList songs={a.tracks.map(toSong)} savedIds={new Set(a.tracks.map((t) => t.id))} />
      </section>
    {/each}
  {/if}
</div>

{#if removing}
  <div class="backdrop" onclick={(e) => e.target === e.currentTarget && (removing = null)} role="presentation">
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="remove-title" tabindex="-1">
      <h2 id="remove-title" class="dialog-title">Delete your local copy of "{removing.album}"?</h2>
      <p class="dialog-sub">
        {removing.tracks.length} track{removing.tracks.length !== 1 ? 's' : ''} ({formatBytes(removing.bytes)}) will be removed from this device.
        The album stays in your library and can be saved again.
      </p>
      <div class="dialog-actions">
        <button class="keep-btn" onclick={() => (removing = null)}>Keep</button>
        <button class="delete-btn" onclick={confirmRemove}>Delete local copy</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 400;
    display: flex;
    align-items: center;
    justify-content: center;
    background: color-mix(in srgb, var(--black) 60%, transparent);
  }
  .dialog {
    width: min(420px, calc(100vw - 32px));
    padding: 20px;
    border-radius: 12px;
    background: var(--bg-elevated);
    border: 1px solid var(--border);
  }
  .dialog-title { font-size: 16px; font-weight: 600; margin-bottom: 8px; }
  .dialog-sub { font-size: 13px; line-height: 1.5; color: var(--text-secondary); }
  .dialog-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 20px; }
  .keep-btn, .delete-btn { font-size: 13px; font-weight: 600; padding: 8px 16px; border-radius: 8px; }
  .keep-btn { border: 1px solid var(--border); color: var(--text-primary); }
  .delete-btn { background: var(--danger); color: var(--on-danger); }

  .offline { padding: 24px; }
  .page-title { font-size: 28px; font-weight: 700; }
  .page-sub, .album-sub, .status-text { color: var(--text-secondary); font-size: 13px; }
  .album { margin-top: 24px; }
  .album-head { display: flex; align-items: center; gap: 16px; margin-bottom: 8px; }
  .cover { width: 64px; height: 64px; border-radius: 6px; object-fit: cover; background: var(--bg-elevated); }
  .album-text { flex: 1; min-width: 0; }
  .album-name { font-size: 18px; font-weight: 600; }
  .remove-btn { color: var(--text-secondary); font-size: 13px; padding: 6px 12px; border-radius: 4px; }
  .remove-btn:hover { background: var(--bg-elevated); color: var(--text-primary); }
  .empty-state { padding: 48px 0; text-align: center; color: var(--text-secondary); }
</style>
