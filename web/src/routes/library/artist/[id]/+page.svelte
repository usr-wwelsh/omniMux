<script lang="ts">
  import { page } from '$app/state';
  import { subsonic, type Artist, type Album, type Song } from '#lib/subsonic';
  import { api, thumbUrl, type YouTubeResult, type ArtistContext } from '#lib/api';
  import { isGuest } from '#lib/auth';
  import { playQueue } from '#lib/stores/player';
  import AlbumCard from '../../../../components/AlbumCard.svelte';

  let artist = $state<Artist | null>(null);
  let albums = $state<Album[]>([]);
  let ytTracks = $state<YouTubeResult[]>([]);
  let ytLoading = $state(false);
  let ytError = $state(false);
  let loading = $state(true);

  let context = $state<ArtistContext | null>(null);
  let contextLoading = $state(false);
  let bioExpanded = $state(false);

  const BIO_PREVIEW_CHARS = 420;
  const bioIsLong = $derived((context?.bio.length ?? 0) > BIO_PREVIEW_CHARS);
  const bioShown = $derived(
    !context?.bio ? '' :
    bioExpanded || !bioIsLong ? context.bio : context.bio.slice(0, BIO_PREVIEW_CHARS).trimEnd() + '…',
  );

  // "Group · Abingdon-on-Thames · formed 1991"
  const originLine = $derived.by(() => {
    if (!context) return '';
    const parts: string[] = [];
    if (context.type) parts.push(context.type);
    if (context.origin) parts.push(context.origin);
    if (context.began) parts.push(`formed ${context.began.slice(0, 4)}`);
    if (context.ended) parts.push(`until ${context.ended.slice(0, 4)}`);
    return parts.join(' · ');
  });

  let playingAll = $state(false);
  let showAllAlbums = $state(false);
  let ytAlbumsVisible = $state(5);
  const YT_ALBUM_STEP = 10;
  const ALBUM_PREVIEW = 8;
  const visibleAlbums = $derived(showAllAlbums ? albums : albums.slice(0, ALBUM_PREVIEW));

  let expandedAlbums = $state<Set<string>>(new Set());
  let downloadingIds = $state<Set<string>>(new Set());
  let downloadedIds = $state<Set<string>>(new Set());
  let downloadingAlbums = $state<Set<string>>(new Set());
  let previewKey = $state<string | null>(null);
  let previewYtId = $state<string | null>(null);

  $effect(() => { loadArtist(page.params.id!); });

  // Group tracks by album, preserving order. Tracks with no album go to "Singles & Other".
  const albumGroups = $derived.by(() => {
    const groups = new Map<string, YouTubeResult[]>();
    for (const t of ytTracks) {
      const key = t.album || 'Singles & Other';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(t);
    }
    return groups;
  });

  async function loadArtist(id: string) {
    loading = true;
    ytLoading = false;
    ytError = false;
    ytTracks = [];
    expandedAlbums = new Set();
    showAllAlbums = false;
    ytAlbumsVisible = 5;
    context = null;
    bioExpanded = false;
    try {
      const data = await subsonic.getArtist(id);
      artist = data.artist;

      contextLoading = true;
      api.getArtistContext(data.artist.name)
        .then((c) => { context = c.found ? c : null; })
        .catch(() => { context = null; })
        .finally(() => { contextLoading = false; });

      const extra = await subsonic.searchArtistAlbums(data.artist.name);
      const seen = new Set(data.albums.map((a) => a.id));
      const merged = [...data.albums, ...extra.filter((a) => !seen.has(a.id))];
      merged.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
      albums = merged;
      if (!$isGuest) {
        ytLoading = true;
        api.getArtistTopicTracks(data.artist.name)
          .then((r) => { ytTracks = r; ytLoading = false; })
          .catch(() => { ytError = true; ytLoading = false; });
      }
    } catch {
      artist = null;
      albums = [];
    } finally {
      loading = false;
    }
  }

  function toggleAlbum(albumName: string) {
    const next = new Set(expandedAlbums);
    if (next.has(albumName)) next.delete(albumName);
    else next.add(albumName);
    expandedAlbums = next;
  }

  async function downloadTrack(track: YouTubeResult) {
    if (downloadingIds.has(track.youtube_id) || downloadedIds.has(track.youtube_id)) return;
    downloadingIds = new Set([...downloadingIds, track.youtube_id]);
    try {
      await api.startDownload(track.url, track.youtube_id, track.title, track.artist, track.album || undefined);
      downloadingIds.delete(track.youtube_id);
      downloadingIds = new Set(downloadingIds);
      downloadedIds = new Set([...downloadedIds, track.youtube_id]);
    } catch {
      downloadingIds.delete(track.youtube_id);
      downloadingIds = new Set(downloadingIds);
    }
  }

  async function downloadAlbumTracks(albumName: string, tracks: YouTubeResult[]) {
    if (downloadingAlbums.has(albumName)) return;
    downloadingAlbums = new Set([...downloadingAlbums, albumName]);
    await Promise.allSettled(tracks.map((t) => downloadTrack(t)));
    downloadingAlbums.delete(albumName);
    downloadingAlbums = new Set(downloadingAlbums);
  }

  function albumDlState(albumName: string, tracks: YouTubeResult[]): 'idle' | 'loading' | 'done' {
    if (downloadingAlbums.has(albumName)) return 'loading';
    if (tracks.every((t) => downloadedIds.has(t.youtube_id))) return 'done';
    return 'idle';
  }

  async function playAllTracks() {
    if (playingAll || albums.length === 0) return;
    playingAll = true;
    try {
      const results = await Promise.all(albums.map((a) => subsonic.getAlbum(a.id)));
      const songs: Song[] = results.flatMap((r) => r.songs);
      if (songs.length > 0) playQueue(songs, 0);
    } finally {
      playingAll = false;
    }
  }

  function formatDuration(seconds: number): string {
    if (!seconds) return '';
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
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

<div class="artist-page">
  {#if loading}
    <p class="loading-text">Loading...</p>
  {:else if artist}
    <h1 class="page-title">{artist.name}</h1>

    {#if contextLoading && !context}
      <p class="loading-text">Loading artist info...</p>
    {:else if context}
      <section class="about">
        {#if originLine}
          <p class="about-origin">{originLine}</p>
        {/if}

        {#if context.bio}
          <p class="about-bio">{bioShown}</p>
          {#if bioIsLong}
            <button class="link-btn" onclick={() => bioExpanded = !bioExpanded}>
              {bioExpanded ? 'Show less' : 'Read more'}
            </button>
          {/if}
        {/if}

        {#if context.tags.length > 0}
          <div class="chip-row">
            {#each context.tags as tag, i (i)}
              <a class="chip" href="/search?q={encodeURIComponent(tag)}">{tag}</a>
            {/each}
          </div>
        {/if}

        {#if context.members.length > 0}
          <p class="about-line"><span class="about-label">Members</span> {context.members.join(', ')}</p>
        {:else if context.member_of.length > 0}
          <p class="about-line"><span class="about-label">Member of</span> {context.member_of.join(', ')}</p>
        {/if}

        {#if context.similar.length > 0}
          <div class="about-line">
            <span class="about-label">Similar</span>
            {#each context.similar as s, i (i)}<a class="similar-link" href="/search?q={encodeURIComponent(s.name)}">{s.name}</a>{#if i < context.similar.length - 1}<span class="sep">·</span>{/if}{/each}
          </div>
        {/if}

        <p class="about-attribution">
          Info from <a href={context.url} target="_blank" rel="noopener noreferrer">{context.url.includes('wikipedia.org') ? 'Wikipedia' : 'MusicBrainz'}</a>{#if context.url.includes('wikipedia.org')},
          <a href="https://musicbrainz.org" target="_blank" rel="noopener noreferrer">MusicBrainz</a>{/if}
          and <a href="https://listenbrainz.org" target="_blank" rel="noopener noreferrer">ListenBrainz</a>, CC BY-SA
        </p>
      </section>
    {/if}

    {#if albums.length > 0}
      <section class="section">
        <div class="section-header">
          <h2 class="section-title">In Your Library</h2>
          <button class="play-all-btn" onclick={playAllTracks} disabled={playingAll}>
            {#if playingAll}
              <svg class="spin" viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/></svg>
            {:else}
              <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
            {/if}
            Play all
          </button>
        </div>
        <p class="muted">{artist.albumCount} album{artist.albumCount !== 1 ? 's' : ''}</p>
        <div class="album-grid">
          {#each visibleAlbums as album (album.id)}
            <AlbumCard {album} />
          {/each}
        </div>
        {#if albums.length > ALBUM_PREVIEW && !showAllAlbums}
          <button class="show-more-btn" onclick={() => showAllAlbums = true}>
            Show all {albums.length} albums
          </button>
        {/if}
      </section>
    {/if}

    {#if !$isGuest}
    <section class="section">
      <h2 class="section-title">On YouTube</h2>
      {#if ytLoading}
        <p class="loading-text">Loading tracks...</p>
      {:else if ytError || ytTracks.length === 0}
        <p class="loading-text">No tracks found on YouTube.</p>
      {:else}
        <p class="muted">{ytTracks.length} tracks · {albumGroups.size} album{albumGroups.size !== 1 ? 's' : ''}</p>
        <div class="yt-album-list">
          {#each [...albumGroups].slice(0, ytAlbumsVisible) as [albumName, tracks] (albumName)}
            {@const isExpanded = expandedAlbums.has(albumName)}
            {@const dlState = albumDlState(albumName, tracks)}
            {@const thumb = tracks[0]?.thumbnail_url}
            <div class="yt-album" class:expanded={isExpanded}>
              <button class="yt-album-header" onclick={() => toggleAlbum(albumName)}>
                {#if thumb}
                  <img src={thumbUrl(thumb)} alt="" class="yt-album-thumb" loading="lazy" />
                {:else}
                  <div class="yt-album-thumb placeholder"></div>
                {/if}
                <div class="yt-album-meta">
                  <span class="yt-album-title">{albumName}</span>
                  <span class="muted small">{tracks.length} track{tracks.length !== 1 ? 's' : ''}</span>
                </div>
                <svg class="chevron" class:rotated={isExpanded} viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                  <path d="M7 10l5 5 5-5z"/>
                </svg>
              </button>

              {#if isExpanded}
                <div class="yt-album-tracks">
                  <div class="track-list-header">
                    {#if dlState === 'done'}
                      <span class="dl-done">All queued</span>
                    {:else if dlState === 'loading'}
                      <span class="dl-loading">
                        <svg class="spin" viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/></svg>
                        Queueing...
                      </span>
                    {:else}
                      <button class="dl-all-btn" onclick={(e) => { e.stopPropagation(); downloadAlbumTracks(albumName, tracks); }}>
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                        Queue all
                      </button>
                    {/if}
                  </div>
                  {#each tracks as track, i (i)}
                    {@const key = `${track.artist}|${track.title}`}
                    {@const isPreviewing = previewKey === key}
                    <div class="yt-track-row" class:yt-track-row--active={isPreviewing}>
                      <span class="track-num">{i + 1}</span>
                      {#if track.thumbnail_url}
                        <img src={thumbUrl(track.thumbnail_url)} alt="" class="track-thumb" loading="lazy" />
                      {:else}
                        <div class="track-thumb placeholder"></div>
                      {/if}
                      <span class="track-title">{track.title}</span>
                      <span class="track-duration">{formatDuration(track.duration)}</span>
                      <button class="preview-btn-small" onclick={() => startPreview(track)} title={isPreviewing ? 'Stop' : 'Preview'} class:preview-btn-small--active={isPreviewing}>
                        {#if isPreviewing}
                          <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M6 6h12v12H6z"/></svg>
                        {:else}
                          <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                        {/if}
                      </button>
                      {#if downloadedIds.has(track.youtube_id)}
                        <span class="track-done" title="Queued">✓</span>
                      {:else if downloadingIds.has(track.youtube_id)}
                        <svg class="spin track-action" viewBox="0 0 24 24" width="16" height="16" fill="var(--text-secondary)"><path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/></svg>
                      {:else}
                        <button class="track-dl-btn" onclick={() => downloadTrack(track)} title="Queue download">
                          <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                        </button>
                      {/if}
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
                </div>
              {/if}
            </div>
          {/each}
        </div>
        {#if ytAlbumsVisible < albumGroups.size}
          <button class="show-more-btn" onclick={() => ytAlbumsVisible += YT_ALBUM_STEP}>
            Show more ({albumGroups.size - ytAlbumsVisible} remaining)
          </button>
        {/if}
      {/if}
    </section>
    {/if}
  {/if}
</div>

<style>
  .artist-page { max-width: 1200px; }

  .page-title { font-size: 32px; font-weight: 700; margin-bottom: 24px; }

  .about {
    background: var(--bg-secondary);
    border-radius: 8px;
    padding: 20px;
    margin-bottom: 36px;
    max-width: 860px;
  }

  .about-origin {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-secondary);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    margin-bottom: 10px;
  }

  .about-bio {
    font-size: 14px;
    line-height: 1.65;
    white-space: pre-line;
    margin-bottom: 8px;
  }

  .link-btn {
    background: none;
    border: none;
    padding: 0;
    color: var(--accent);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .link-btn:hover { text-decoration: underline; }

  .chip-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 14px;
  }

  .chip {
    padding: 4px 12px;
    background: var(--bg-elevated);
    border-radius: 20px;
    font-size: 12px;
    color: var(--text-secondary);
    transition: color 0.2s, background 0.2s;
  }

  .chip:hover { color: var(--text-primary); background: var(--bg-highlight); }

  .about-line {
    font-size: 13px;
    color: var(--text-secondary);
    margin-top: 12px;
    line-height: 1.6;
  }

  .about-label {
    font-weight: 600;
    color: var(--text-primary);
    margin-right: 6px;
  }

  .similar-link { color: var(--text-secondary); }
  .similar-link:hover { color: var(--accent); text-decoration: underline; }
  .sep { margin: 0 6px; opacity: 0.5; }

  .about-attribution {
    font-size: 11px;
    color: var(--text-subdued);
    margin-top: 16px;
  }

  .about-attribution a { color: var(--text-subdued); text-decoration: underline; }
  .about-attribution a:hover { color: var(--text-secondary); }

  .section { margin-bottom: 36px; }

  .section-header {
    display: flex;
    align-items: center;
    gap: 16px;
    margin-bottom: 12px;
  }

  .section-title { font-size: 20px; font-weight: 700; margin: 0; }

  .play-all-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    background: var(--accent);
    border: none;
    color: #fff;
    font-size: 13px;
    font-weight: 600;
    padding: 6px 14px;
    border-radius: 20px;
    cursor: pointer;
    transition: opacity 0.15s;
  }

  .play-all-btn:disabled { opacity: 0.6; cursor: default; }
  .play-all-btn:not(:disabled):hover { opacity: 0.85; }

  .show-more-btn {
    margin-top: 12px;
    background: none;
    border: 1px solid var(--text-secondary);
    color: var(--text-secondary);
    font-size: 13px;
    padding: 6px 16px;
    border-radius: 4px;
    cursor: pointer;
    transition: all 0.15s;
  }

  .show-more-btn:hover { border-color: var(--text-primary); color: var(--text-primary); }

  .muted { color: var(--text-secondary); font-size: 14px; margin-bottom: 16px; }

  .small { font-size: 12px; }

  .album-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 16px;
  }

  .yt-album-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .yt-album {
    border-radius: 8px;
    overflow: hidden;
    border: 1px solid transparent;
    transition: border-color 0.15s;
  }

  .yt-album.expanded { border-color: var(--bg-elevated); }

  .yt-album-header {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 10px;
    width: 100%;
    background: none;
    border: none;
    color: var(--text-primary);
    cursor: pointer;
    border-radius: 8px;
    text-align: left;
    transition: background 0.1s;
  }

  .yt-album-header:hover { background: var(--bg-secondary); }

  .yt-album-thumb {
    width: 48px;
    height: 48px;
    border-radius: 4px;
    object-fit: cover;
    flex-shrink: 0;
  }

  .yt-album-thumb.placeholder { background: var(--bg-elevated); }

  .yt-album-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .yt-album-title {
    font-size: 14px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chevron {
    flex-shrink: 0;
    color: var(--text-secondary);
    transition: transform 0.2s;
  }

  .chevron.rotated { transform: rotate(180deg); }

  .yt-album-tracks { padding: 0 10px 10px 10px; }

  .track-list-header {
    display: flex;
    align-items: center;
    padding: 6px 0 8px 0;
    border-bottom: 1px solid var(--bg-elevated);
    margin-bottom: 4px;
  }

  .dl-all-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    background: none;
    border: 1px solid var(--text-secondary);
    color: var(--text-secondary);
    font-size: 12px;
    padding: 4px 10px;
    border-radius: 4px;
    cursor: pointer;
    transition: all 0.15s;
  }

  .dl-all-btn:hover { border-color: var(--text-primary); color: var(--text-primary); }

  .dl-done { font-size: 12px; color: var(--accent); }

  .dl-loading {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .yt-track-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 5px 4px;
    border-radius: 6px;
    transition: background 0.1s;
  }

  .yt-track-row:hover { background: var(--bg-secondary); }

  .track-num {
    width: 20px;
    text-align: right;
    font-size: 12px;
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  .track-thumb {
    width: 32px;
    height: 32px;
    border-radius: 3px;
    object-fit: cover;
    flex-shrink: 0;
  }

  .track-thumb.placeholder { background: var(--bg-elevated); }

  .track-title {
    flex: 1;
    font-size: 13px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .track-duration {
    font-size: 12px;
    color: var(--text-secondary);
    flex-shrink: 0;
    width: 38px;
    text-align: right;
  }

  .track-dl-btn {
    background: none;
    border: none;
    color: var(--text-secondary);
    cursor: pointer;
    padding: 4px;
    display: flex;
    align-items: center;
    border-radius: 4px;
    flex-shrink: 0;
    transition: color 0.15s;
  }

  .track-dl-btn:hover { color: var(--text-primary); }

  .track-done {
    font-size: 13px;
    color: var(--accent);
    flex-shrink: 0;
    width: 24px;
    text-align: center;
  }

  .track-action { flex-shrink: 0; }

  .loading-text { color: var(--text-secondary); font-size: 14px; }

  @keyframes spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  .spin { animation: spin 1s linear infinite; }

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
