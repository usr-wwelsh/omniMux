<script lang="ts">
  import { subsonic, type Album, type Song, type Playlist } from '#lib/subsonic';
  import AlbumCard from '../components/AlbumCard.svelte';
  import TrackList from '../components/TrackList.svelte';
  import WrappedBanner from '../components/WrappedBanner.svelte';
  import { otherDevices, listenHere } from '#lib/stores/devices';
  import { addToQueue } from '#lib/stores/player';
  import { streamUrl } from '#lib/subsonic';
  import { autoDJActive, toggleAutoDJ } from '#lib/stores/autodj';
  import { isGuest } from '#lib/auth';

  let randomAlbums = $state<Album[]>([]);
  let randomSongs = $state<Song[]>([]);
  let moodPlaylists = $state<Playlist[]>([]);
  let recentAlbums = $state<Album[]>([]);
  let loading = $state(true);
  let albumsLoading = $state(false);

  const now = new Date();
  const greeting = now.getHours() < 12 ? 'morning' : now.getHours() < 18 ? 'afternoon' : 'evening';
  const today = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  const activeDevices = $derived($otherDevices.filter((d) => d.track && d.is_playing));

  $effect(() => {
    loadHome();
  });

  async function loadHome() {
    loading = true;
    try {
      const [albums, songs, playlists, recent] = await Promise.all([
        subsonic.getRandomAlbums(6),
        subsonic.getRandomSongs(10),
        subsonic.getPlaylists(),
        $isGuest ? Promise.resolve([]) : subsonic.getRecentlyPlayed(6),
      ]);
      randomAlbums = albums;
      randomSongs = songs;
      moodPlaylists = playlists.filter((p) => p.name.startsWith('Mood: '));
      recentAlbums = recent;
    } catch {
      // Library may be empty
    } finally {
      loading = false;
    }
  }

  async function refreshAlbums() {
    albumsLoading = true;
    try {
      randomAlbums = await subsonic.getRandomAlbums(6);
    } catch {
      // Library may be empty
    } finally {
      albumsLoading = false;
    }
  }
</script>

<div class="home">
  <div class="page-header">
    <div>
      <h1 class="page-title">Good {greeting}</h1>
      <p class="page-subtitle">{today}</p>
    </div>
    <div class="header-actions">
      <button
        class="autodj-btn"
        class:autodj-btn--active={$autoDJActive}
        onclick={toggleAutoDJ}
        title={$autoDJActive ? 'Stop Auto DJ' : 'Start Auto DJ'}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55C7.79 13 6 14.79 6 17s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/><circle cx="18" cy="7" r="3"/></svg>
        {$autoDJActive ? 'Auto DJ: On' : 'Auto DJ'}
      </button>
      <a href="/settings" class="settings-link" aria-label="Settings">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>
      </a>
    </div>
  </div>

  <WrappedBanner />

  {#if activeDevices.length > 0}
    <section class="section">
      <h2 class="section-title">Playing on other devices</h2>
      <div class="device-cards">
        {#each activeDevices as device (device.device_id)}
          <div class="device-card">
            <div class="device-card-info">
              <div class="device-card-name">{device.device_name}</div>
              <div class="device-card-track">{device.track!.title}</div>
              <div class="device-card-artist">{device.track!.artist}</div>
            </div>
            <div class="device-card-actions">
              <button class="device-action-btn device-action-btn--primary" onclick={() => listenHere(device)}>
                Listen here
              </button>
              <button class="device-action-btn" onclick={async () => { if (device.track) { const url = await streamUrl(device.track.id); addToQueue({ id: device.track.id, title: device.track.title, artist: device.track.artist, album: device.track.album, artistId: '', albumId: '', duration: device.track.duration, streamUrl: url, coverUrl: device.track.cover_url ?? undefined }); } }}>
                Add to queue
              </button>
            </div>
          </div>
        {/each}
      </div>
    </section>
  {/if}

  {#if loading}
    <section class="section" aria-busy="true" aria-label="Loading">
      <div class="album-shelf">
        <div class="album-grid">
          {#each Array(6) as _, i (i)}
            <div class="album-skeleton">
              <div class="album-skeleton-cover"></div>
              <div class="album-skeleton-line album-skeleton-line--title"></div>
              <div class="album-skeleton-line album-skeleton-line--sub"></div>
            </div>
          {/each}
        </div>
      </div>
    </section>
  {:else}
    {#if moodPlaylists.length > 0}
      <section class="section">
        <h2 class="section-title">Moods</h2>
        <div class="mood-chips">
          {#each moodPlaylists as playlist (playlist.id)}
            <a href="/playlists/{playlist.id}" class="mood-chip">
              {playlist.name.slice(6)}
            </a>
          {/each}
        </div>
      </section>
    {/if}

    {#if recentAlbums.length > 0}
      <section class="section">
        <div class="section-header">
          <h2 class="section-title">Jump back in</h2>
          <a href="/history" class="see-all">History →</a>
        </div>
        <div class="album-shelf">
          <div class="recent-grid">
            {#each recentAlbums as album (album.id)}
              <AlbumCard {album} compact />
            {/each}
          </div>
        </div>
      </section>
    {/if}

    {#if randomAlbums.length > 0}
      <section class="section">
        <div class="section-header">
          <h2 class="section-title">From your library</h2>
          <button class="refresh-btn" class:refresh-btn--spinning={albumsLoading} onclick={refreshAlbums} disabled={albumsLoading} title="Refresh">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/></svg>
          </button>
        </div>
        <div class="album-shelf">
          <div class="album-grid">
            {#if albumsLoading}
              {#each Array(6) as _, i (i)}
                <div class="album-skeleton">
                  <div class="album-skeleton-cover"></div>
                  <div class="album-skeleton-line album-skeleton-line--title"></div>
                  <div class="album-skeleton-line album-skeleton-line--sub"></div>
                </div>
              {/each}
            {:else}
              {#each randomAlbums as album (album.id)}
                <AlbumCard {album} />
              {/each}
            {/if}
          </div>
        </div>
      </section>
    {/if}

    {#if randomSongs.length > 0}
      <section class="section">
        <h2 class="section-title">Shuffle</h2>
        <TrackList songs={randomSongs} showAlbum />
      </section>
    {/if}

    {#if randomAlbums.length === 0 && randomSongs.length === 0}
      <div class="empty-state">
        <svg viewBox="0 0 24 24" width="64" height="64" fill="var(--text-subdued)"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55C7.79 13 6 14.79 6 17s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>
        <h2>Your library is empty</h2>
        <p>Search for music on YouTube and cache it to build your library.</p>
        <a href="/search" class="cta-btn">Start searching</a>
      </div>
    {/if}
  {/if}
</div>

<style>
  .home {
    max-width: 1200px;
  }

  .page-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 32px;
  }

  .page-title {
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  .page-subtitle {
    margin-top: 4px;
    font-size: 13px;
    color: var(--text-subdued);
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .autodj-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 7px 14px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: transparent;
    color: var(--text-secondary);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: border-color 0.15s var(--ease), background-color 0.15s var(--ease), color 0.15s var(--ease);
    white-space: nowrap;
  }

  .autodj-btn:hover:not(:disabled) {
    border-color: var(--text-subdued);
    color: var(--text-primary);
  }

  .autodj-btn--active,
  .autodj-btn--active:hover:not(:disabled) {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    color: var(--accent);
  }

  .autodj-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .settings-link {
    display: none;
    color: var(--text-subdued);
    padding: 4px;
    transition: color 0.15s;
  }

  .settings-link:hover {
    color: var(--text-primary);
  }

  .section {
    margin-bottom: 32px;
  }

  .section-header {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 30px;
    margin-bottom: 12px;
  }

  .section-title {
    font-size: 18px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .section > .section-title {
    margin-bottom: 12px;
  }

  .see-all {
    margin-left: auto;
    font-size: 13px;
    font-weight: 500;
    color: var(--text-subdued);
    transition: color 0.15s var(--ease);
  }

  .see-all:hover {
    color: var(--text-primary);
  }

  .refresh-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    border: none;
    background: transparent;
    color: var(--text-subdued);
    cursor: pointer;
    transition: color 0.15s, background 0.15s;
    flex-shrink: 0;
  }

  .refresh-btn:hover:not(:disabled) {
    color: var(--text-primary);
    background: var(--bg-elevated);
  }

  .refresh-btn:disabled {
    cursor: not-allowed;
  }

  .refresh-btn--spinning svg {
    animation: refresh-spin 0.8s linear infinite;
  }

  @keyframes refresh-spin {
    to {
      transform: rotate(360deg);
    }
  }

  .album-skeleton {
    display: flex;
    flex-direction: column;
    padding: 12px;
    background: var(--bg-secondary);
    border-radius: var(--radius-md);
  }

  .album-skeleton-cover {
    width: 100%;
    aspect-ratio: 1;
    border-radius: 4px;
    background: var(--bg-elevated);
    margin-bottom: 12px;
  }

  .album-skeleton-line {
    height: 14px;
    border-radius: 4px;
    background: var(--bg-elevated);
  }

  .album-skeleton-line--title {
    width: 80%;
    margin-bottom: 8px;
  }

  .album-skeleton-line--sub {
    width: 50%;
    height: 12px;
  }

  .album-skeleton-cover,
  .album-skeleton-line {
    animation: skeleton-pulse 1.4s ease-in-out infinite;
  }

  @keyframes skeleton-pulse {
    0%, 100% {
      opacity: 0.5;
    }
    50% {
      opacity: 1;
    }
  }

  .album-shelf {
    container-type: inline-size;
  }

  .album-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  @container (width < 480px) {
    .album-grid > :global(:nth-child(n + 5)) {
      display: none;
    }
  }

  @container (480px <= width < 640px) {
    .album-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .album-grid > :global(:nth-child(n + 4)) {
      display: none;
    }
  }

  @container (640px <= width < 800px) {
    .album-grid {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
    .album-grid > :global(:nth-child(n + 5)) {
      display: none;
    }
  }

  @container (800px <= width < 960px) {
    .album-grid {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
    .album-grid > :global(:nth-child(n + 6)) {
      display: none;
    }
  }

  @container (width >= 960px) {
    .album-grid {
      grid-template-columns: repeat(6, minmax(0, 1fr));
    }
  }

  .recent-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  @container (width < 520px) {
    .recent-grid > :global(:nth-child(n + 5)) {
      display: none;
    }
  }

  @container (width >= 520px) {
    .recent-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @container (width >= 800px) {
    .recent-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  .mood-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .mood-chip {
    padding: 7px 16px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg-secondary);
    color: var(--text-secondary);
    font-size: 13.5px;
    font-weight: 500;
    transition: border-color 0.15s var(--ease), color 0.15s var(--ease), background-color 0.15s var(--ease);
    white-space: nowrap;
  }

  .mood-chip:hover {
    border-color: var(--accent);
    color: var(--text-primary);
    background: var(--bg-elevated);
  }

  .device-cards {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .device-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 14px 16px;
    background: var(--bg-secondary);
    border-radius: var(--radius-md);
  }

  .device-card-name {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-subdued);
    margin-bottom: 3px;
  }

  .device-card-track {
    font-size: 14px;
    font-weight: 600;
    color: var(--text-primary);
  }

  .device-card-artist {
    font-size: 12px;
    color: var(--text-secondary);
    margin-top: 2px;
  }

  .device-card-actions {
    display: flex;
    gap: 8px;
    flex-shrink: 0;
  }

  .device-action-btn {
    padding: 7px 14px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: transparent;
    color: var(--text-primary);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    transition: border-color 0.15s var(--ease), opacity 0.15s var(--ease);
  }

  .device-action-btn:hover {
    border-color: var(--text-primary);
  }

  .device-action-btn--primary {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
  }

  .device-action-btn--primary:hover {
    opacity: 0.85;
  }

  @media (max-width: 600px) {
    .device-card {
      flex-direction: column;
      align-items: flex-start;
    }
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 80px 0;
    text-align: center;
    color: var(--text-secondary);
  }

  .empty-state h2 {
    color: var(--text-primary);
    font-size: 24px;
  }

  .empty-state p {
    font-size: 14px;
    max-width: 300px;
  }

  .cta-btn {
    display: inline-block;
    margin-top: 8px;
    padding: 12px 32px;
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
    border-radius: var(--radius-sm);
    transition: background 0.15s;
  }

  .cta-btn:hover {
    background: var(--accent-hover);
  }

  @media (max-width: 768px) {
    .page-title {
      font-size: 24px;
    }
    .settings-link {
      display: flex;
    }
  }
</style>
