<script lang="ts">
  import { page } from '$app/state';
  import { subsonic, type Artist, type Album } from '#lib/subsonic';
  import { api, thumbUrl, type YouTubeAlbumResult, type YouTubeResult } from '#lib/api';
  import AlbumCard from '../../../components/AlbumCard.svelte';

  let name = $derived(decodeURIComponent(page.params.name!));

  let libraryArtist = $state<Artist | null>(null);
  let libraryAlbums = $state<Album[]>([]);
  let ytAlbums = $state<YouTubeAlbumResult[]>([]);
  let ytLoading = $state(true);
  let showAllYt = $state(false);
  let importingAlbums = $state<Set<string>>(new Set());
  let importedAlbums = $state<Set<string>>(new Set());
  let expandedAlbum = $state<string | null>(null);
  let previewTracks = $state<Map<string, YouTubeResult[]>>(new Map());
  let loadingPreview = $state<Set<string>>(new Set());
  let previewKey = $state<string | null>(null);
  let previewYtId = $state<string | null>(null);

  const YT_PREVIEW = 8;
  const visibleYtAlbums = $derived(showAllYt ? ytAlbums : ytAlbums.slice(0, YT_PREVIEW));

  $effect(() => {
    load(name);
  });

  async function load(artistName: string) {
    ytLoading = true;
    libraryArtist = null;
    libraryAlbums = [];
    ytAlbums = [];
    showAllYt = false;

    // Phase 1: quick initial albums + library search in parallel
    const [libraryResult, quickYt] = await Promise.allSettled([
      subsonic.search(artistName),
      api.getArtistYouTubeAlbums(artistName, 200, true),
    ]);

    if (libraryResult.status === 'fulfilled') {
      const match = libraryResult.value.artists.find(
        (a) => a.name.toLowerCase() === artistName.toLowerCase()
      ) ?? libraryResult.value.artists[0] ?? null;
      if (match) {
        libraryArtist = match;
        try {
          const data = await subsonic.getArtist(match.id);
          libraryAlbums = data.albums;
        } catch { /* non-fatal */ }
      }
    }

    if (quickYt.status === 'fulfilled' && quickYt.value.length > 0) {
      ytAlbums = quickYt.value;
      ytLoading = false;
    }

    // Phase 2: full album list (calls get_artist_albums for complete discography)
    try {
      const fullYt = await api.getArtistYouTubeAlbums(artistName, 200, false);
      if (fullYt.length > 0) ytAlbums = fullYt;
    } catch { /* non-fatal */ }

    ytLoading = false;
  }

  async function togglePreview(album: YouTubeAlbumResult) {
    if (expandedAlbum === album.playlist_id) {
      expandedAlbum = null;
      return;
    }
    expandedAlbum = album.playlist_id;
    if (!previewTracks.has(album.playlist_id)) {
      loadingPreview = new Set([...loadingPreview, album.playlist_id]);
      try {
        const tracks = await api.getYouTubeAlbumTracks(name, album.title);
        previewTracks = new Map([...previewTracks, [album.playlist_id, tracks]]);
      } catch {
        previewTracks = new Map([...previewTracks, [album.playlist_id, []]]);
      } finally {
        loadingPreview.delete(album.playlist_id);
        loadingPreview = new Set(loadingPreview);
      }
    }
  }

  async function importAlbum(album: YouTubeAlbumResult) {
    importingAlbums = new Set([...importingAlbums, album.playlist_id]);
    try {
      await api.importPlaylist(album.url, album.title, album.title, album.artist || name);
      importingAlbums.delete(album.playlist_id);
      importingAlbums = new Set(importingAlbums);
      importedAlbums = new Set([...importedAlbums, album.playlist_id]);
    } catch {
      importingAlbums.delete(album.playlist_id);
      importingAlbums = new Set(importingAlbums);
    }
  }

  function startPreview(track: YouTubeResult) {
    const key = `${track.artist}|${track.title}`;
    if (previewKey === key) {
      previewKey = null;
      previewYtId = null;
      return;
    }
    previewKey = key;
    previewYtId = track.youtube_id;
  }
</script>

<div class="browse-page">
  <div class="browse-header">
    <div class="browse-avatar">{name.charAt(0).toUpperCase()}</div>
    <div class="browse-info">
      <h1 class="browse-name">{name}</h1>
      {#if libraryArtist}
        <a href="/library/artist/{libraryArtist.id}" class="library-link">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-1 9h-4v4h-2v-4H9V9h4V5h2v4h4v2z"/></svg>
          In your library ({libraryArtist.albumCount} album{libraryArtist.albumCount !== 1 ? 's' : ''})
        </a>
      {/if}
    </div>
  </div>

  {#if libraryAlbums.length > 0}
    <section class="section">
      <h2 class="section-title">In Your Library</h2>
      <div class="album-grid">
        {#each libraryAlbums as album (album.id)}
          <AlbumCard {album} />
        {/each}
      </div>
    </section>
  {/if}

  <section class="section">
    <h2 class="section-title">YouTube Albums</h2>
    {#if ytLoading}
      <p class="status-text">Searching YouTube...</p>
    {:else if ytAlbums.length === 0}
      <p class="status-text">No albums found on YouTube.</p>
    {:else}
      <div class="yt-album-grid">
        {#each visibleYtAlbums as album (album.playlist_id)}
          <div class="yt-album-card" class:expanded={expandedAlbum === album.playlist_id}>
            <button class="yt-album-header" onclick={() => togglePreview(album)}>
              {#if album.thumbnail_url}
                <img src={thumbUrl(album.thumbnail_url)} alt={album.title} class="yt-album-art" loading="lazy" />
              {:else}
                <div class="yt-album-art placeholder">
                  <svg viewBox="0 0 24 24" width="40" height="40" fill="var(--text-subdued)"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55C7.79 13 6 14.79 6 17s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>
                </div>
              {/if}
              <div class="yt-album-name">{album.title}</div>
              {#if album.track_count > 0}
                <div class="yt-album-meta">
                  {album.track_count} tracks
                  <svg class="chevron" class:open={expandedAlbum === album.playlist_id} viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M7 10l5 5 5-5z"/></svg>
                </div>
              {/if}
            </button>

            {#if expandedAlbum === album.playlist_id}
              <div class="yt-track-list">
                {#if loadingPreview.has(album.playlist_id)}
                  <p class="preview-loading">Loading tracks...</p>
                {:else}
                  {#each (previewTracks.get(album.playlist_id) ?? []) as track, i (i)}
                    {@const key = `${track.artist}|${track.title}`}
                    {@const isPreviewing = previewKey === key}
                    <div class="yt-track-row" class:yt-track-row--active={isPreviewing}>
                      <span class="yt-track-num">{i + 1}</span>
                      <span class="yt-track-title">{track.title}</span>
                      <span class="yt-track-dur">{Math.floor(track.duration / 60)}:{String(track.duration % 60).padStart(2, '0')}</span>
                      <button class="preview-btn-small" onclick={() => startPreview(track)} title={isPreviewing ? 'Stop' : 'Preview'} class:preview-btn-small--active={isPreviewing}>
                        {#if isPreviewing}
                          <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M6 6h12v12H6z"/></svg>
                        {:else}
                          <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                        {/if}
                      </button>
                      {#if isPreviewing && previewYtId}
                        <div class="preview-player-inline">
                          <iframe
                            src="https://www.youtube.com/embed/{previewYtId}?autoplay=1"
                            allow="autoplay; encrypted-media"
                            referrerpolicy="strict-origin-when-cross-origin"
                            allowfullscreen
                            frameborder="0"
                            title="Preview"
                          ></iframe>
                        </div>
                      {/if}
                    </div>
                  {/each}
                  {#if (previewTracks.get(album.playlist_id) ?? []).length === 0 && !loadingPreview.has(album.playlist_id)}
                    <p class="preview-loading">No tracks found</p>
                  {/if}
                {/if}
              </div>
            {/if}

            <div class="yt-album-actions">
              {#if importedAlbums.has(album.playlist_id)}
                <a href="/playlists" class="yt-album-imported">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="var(--accent)"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>
                  View in Playlists
                </a>
              {:else if importingAlbums.has(album.playlist_id)}
                <span class="yt-album-importing">
                  <svg class="spin" viewBox="0 0 24 24" width="12" height="12" fill="var(--text-secondary)"><path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/></svg>
                  Importing...
                </span>
              {:else}
                <button class="yt-album-import-btn" onclick={() => importAlbum(album)}>
                  Import Album
                </button>
              {/if}
            </div>
          </div>
        {/each}
      </div>
      {#if ytAlbums.length > YT_PREVIEW}
        <button class="show-more-btn" onclick={() => showAllYt = !showAllYt}>
          {showAllYt ? 'Show less' : `Show ${ytAlbums.length - YT_PREVIEW} more albums`}
        </button>
      {/if}
    {/if}
  </section>
</div>

<style>
  .browse-page {
    max-width: 1200px;
  }

  .browse-header {
    display: flex;
    align-items: center;
    gap: 20px;
    margin-bottom: 32px;
  }

  .browse-avatar {
    width: 80px;
    height: 80px;
    border-radius: 50%;
    background: var(--bg-elevated);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 32px;
    font-weight: 700;
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  .browse-info {
    min-width: 0;
  }

  .browse-name {
    font-size: 32px;
    font-weight: 800;
    margin-bottom: 6px;
  }

  .library-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    color: var(--accent);
    font-weight: 600;
  }

  .library-link:hover {
    text-decoration: underline;
  }

  .section {
    margin-bottom: 36px;
  }

  .section-title {
    font-size: 20px;
    font-weight: 700;
    margin-bottom: 16px;
  }

  .album-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 16px;
  }

  .yt-album-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 14px;
  }

  @media (max-width: 600px) {
    .album-grid,
    .yt-album-grid {
      grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
      gap: 12px;
    }
  }

  .yt-album-card {
    display: flex;
    flex-direction: column;
    background: var(--bg-secondary);
    border-radius: 8px;
    padding: 12px;
    gap: 6px;
  }

  .yt-album-card.expanded {
    background: var(--bg-elevated);
  }

  .yt-album-header {
    display: flex;
    flex-direction: column;
    gap: 6px;
    background: none;
    border: none;
    padding: 0;
    color: inherit;
    text-align: left;
    cursor: pointer;
    width: 100%;
  }

  .chevron {
    display: inline-block;
    vertical-align: middle;
    margin-left: 2px;
    transition: transform 0.2s;
  }

  .chevron.open {
    transform: rotate(180deg);
  }

  .yt-album-actions {
    margin-top: 4px;
  }

  .yt-track-list {
    border-top: 1px solid var(--bg-highlight, rgba(255,255,255,0.08));
    padding-top: 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .yt-track-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    padding: 2px 0;
  }

  .yt-track-num {
    color: var(--text-subdued);
    min-width: 16px;
    text-align: right;
    flex-shrink: 0;
  }

  .yt-track-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .yt-track-dur {
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  .preview-loading {
    font-size: 12px;
    color: var(--text-secondary);
    padding: 4px 0;
  }

  .yt-album-art {
    width: 100%;
    aspect-ratio: 1;
    border-radius: 4px;
    object-fit: cover;
    margin-bottom: 4px;
  }

  .yt-album-art.placeholder {
    background: var(--bg-elevated);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .yt-album-name {
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .yt-album-meta {
    font-size: 11px;
    color: var(--text-secondary);
  }

  .yt-album-import-btn {
    margin-top: 4px;
    padding: 5px 0;
    background: transparent;
    border: 1px solid var(--text-secondary);
    border-radius: 12px;
    color: var(--text-primary);
    font-size: 11px;
    font-weight: 600;
    transition: all 0.15s;
  }

  .yt-album-import-btn:hover {
    border-color: var(--text-primary);
  }

  .yt-album-importing {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    font-size: 11px;
    color: var(--text-secondary);
    margin-top: 4px;
  }

  .yt-album-imported {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    font-size: 11px;
    color: var(--accent);
    font-weight: 600;
    margin-top: 4px;
  }

  .show-more-btn {
    margin-top: 16px;
    padding: 8px 20px;
    background: transparent;
    border: 1px solid var(--text-secondary);
    border-radius: 16px;
    color: var(--text-primary);
    font-size: 13px;
    font-weight: 600;
    transition: all 0.15s;
  }

  .show-more-btn:hover {
    border-color: var(--text-primary);
  }

  .status-text {
    color: var(--text-secondary);
    font-size: 14px;
  }

  @keyframes spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  .spin {
    animation: spin 1s linear infinite;
  }

  .preview-btn-small {
    width: 20px;
    height: 20px;
    flex-shrink: 0;
    background: none;
    border: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-subdued);
    border-radius: 4px;
    transition: color 0.12s, background 0.12s;
  }

  .preview-btn-small:hover:not(:disabled) {
    color: var(--accent, #1db954);
    background: color-mix(in srgb, var(--accent, #1db954) 12%, transparent);
  }

  .preview-btn-small--active {
    color: var(--accent, #1db954);
  }

  .yt-track-row--active {
    background: color-mix(in srgb, var(--accent, #1db954) 8%, transparent);
    padding: 2px 4px;
    border-radius: 4px;
  }

  .preview-player-inline {
    grid-column: 1 / -1;
    width: 100%;
    margin-top: 4px;
  }

  .preview-player-inline iframe {
    width: 100%;
    height: 120px;
    border: none;
    display: block;
  }
</style>
