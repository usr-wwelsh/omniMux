<script lang="ts">
  import { subsonic, coverArtUrl, type Album, type Song, type Playlist } from '#lib/subsonic';
  import { errorMessage } from '#lib/errors';
  import { api, type YouTubeResult, type AlbumContext } from '#lib/api';
  import { isGuest } from '#lib/auth';
  import { invalidateLibrary } from '#lib/stores/libraryCache';
  import TrackList from '../../../../components/TrackList.svelte';
  import RelatedAlbums from '../../../../components/RelatedAlbums.svelte';
  import CoverPickerModal from '../../../../components/CoverPickerModal.svelte';
  import { hasCoverOverride } from '#lib/covers';
  import { refreshCurrentArt } from '#lib/stores/player';
  import { listTracks } from '#lib/offlineStore';
  import { downloadTracks, bytesToDownload, type DownloadResult } from '#lib/offlineDownload';
  import { formatBytes } from '#lib/formatBytes';

  let savedIds = $state<Set<string>>(new Set());
  let selecting = $state(false);
  let selected = $state<Set<string>>(new Set());
  let confirmSave = $state(false);
  let saving = $state(false);
  let saveProgress = $state({ done: 0, total: 0 });
  let saveResult = $state<DownloadResult | null>(null);
  let saveAbort: AbortController | null = null;

  async function refreshSaved(albumId: string) {
    try {
      savedIds = new Set((await listTracks(albumId)).map((t) => t.id));
    } catch {
      savedIds = new Set();
    }
  }

  function startSelecting() {
    selected = new Set(unsaved.map((s) => s.id));
    saveResult = null;
    selecting = true;
  }

  function stopSelecting() {
    selecting = false;
    confirmSave = false;
    selected = new Set();
  }

  function toggleSelected(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selected = next;
  }

  async function runSave() {
    if (!album || saving) return;
    saving = true;
    saveResult = null;
    saveProgress = { done: 0, total: selectedSongs.length };
    saveAbort = new AbortController();
    await navigator.storage?.persist?.().catch(() => false);
    saveResult = await downloadTracks(selectedSongs, undefined, {
      signal: saveAbort.signal,
      onProgress: (p) => (saveProgress = p),
    });
    saveAbort = null;
    saving = false;
    await refreshSaved(album.id);
    if (!saveResult.failed.length && !saveResult.quotaExceeded) {
      stopSelecting();
    } else {
      confirmSave = false;
    }
  }

  function cancelSave() {
    saveAbort?.abort();
  }

  // --- merge modal state ---
  let mergeOpen = $state(false);
  type ScoredAlbum = Album & { _score: number };
  let mergeAlbums = $state<ScoredAlbum[]>([]);
  let mergeSelected = $state<Set<string>>(new Set());
  let mergeFilter = $state('');
  let mergeLoading = $state(false);
  let merging = $state(false);
  let mergeResult = $state<string | null>(null);

  function norm(s: string) {
    return s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function wordSim(a: string, b: string): number {
    const aw = new Set(a.split(' ').filter(Boolean));
    const bw = b.split(' ').filter(Boolean);
    if (!aw.size && !bw.length) return 1;
    if (!aw.size || !bw.length) return 0;
    const hits = bw.filter(w => aw.has(w)).length;
    const union = new Set([...aw, ...bw]).size;
    return hits / union;
  }

  function albumScore(current: Album, candidate: Album): number {
    const cn = norm(current.name), ca = norm(current.artist);
    const dn = norm(candidate.name), da = norm(candidate.artist);
    let nameSim = cn === dn ? 1 : (cn.includes(dn) || dn.includes(cn)) ? 0.75 : wordSim(cn, dn);
    let artistSim = ca === da ? 1 : (ca.includes(da) || da.includes(ca)) ? 0.7 : wordSim(ca, da);
    return nameSim * 0.6 + artistSim * 0.4;
  }

  async function openMergeModal() {
    if (!album) return;
    mergeOpen = true;
    mergeSelected = new Set();
    mergeFilter = '';
    mergeResult = null;
    mergeLoading = true;
    try {
      const all = await subsonic.getAllAlbums();
      mergeAlbums = all
        .filter(a => a.id !== album!.id)
        .map((a): ScoredAlbum => ({ ...a, _score: albumScore(album!, a) }))
        .sort((a, b) => b._score - a._score);
    } catch {
      mergeAlbums = [];
    } finally {
      mergeLoading = false;
    }
  }

  let mergeFiltered = $derived(
    mergeFilter.trim()
      ? mergeAlbums.filter(a =>
          norm(a.name).includes(norm(mergeFilter)) || norm(a.artist).includes(norm(mergeFilter))
        )
      : mergeAlbums
  );

  function toggleMerge(id: string) {
    const s = new Set(mergeSelected);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    mergeSelected = s;
  }

  async function confirmMerge() {
    if (!album || mergeSelected.size === 0) return;
    merging = true;
    mergeResult = null;
    try {
      const sources = mergeAlbums
        .filter(a => mergeSelected.has(a.id))
        .map(a => ({ album: a.name, artist: a.artist }));
      const r = await api.mergeAlbums(album.name, album.artist, sources);
      mergeResult = r.errors.length
        ? `Merged ${r.merged} tracks. Errors: ${r.errors.join(', ')}`
        : `Merged ${r.merged} tracks into "${album.name}".`;
      mergeSelected = new Set();
      // Albums just disappeared into this one — the cached list is wrong now.
      invalidateLibrary();
    } catch (e) {
      mergeResult = `Error: ${errorMessage(e)}`;
    } finally {
      merging = false;
    }
  }

  let { data } = $props();

  let album = $state<Album | null>(null);
  let songs = $state<Song[]>([]);
  const unsaved = $derived(songs.filter((s) => !savedIds.has(s.id)));
  const selectedSongs = $derived(songs.filter((s) => selected.has(s.id)));
  const selectedBytes = $derived(bytesToDownload(selectedSongs, savedIds));
  let playlistsBySong = $state<Map<string, Playlist[]>>(new Map());
  let coverUrl = $state('');
  let coverPicker = $state(false);
  let loading = $state(true);

  let context = $state<AlbumContext | null>(null);
  let wikiExpanded = $state(false);

  const WIKI_PREVIEW_CHARS = 420;
  const wikiIsLong = $derived((context?.wiki.length ?? 0) > WIKI_PREVIEW_CHARS);
  const wikiShown = $derived(
    !context?.wiki ? '' :
    wikiExpanded || !wikiIsLong ? context.wiki : context.wiki.slice(0, WIKI_PREVIEW_CHARS).trimEnd() + '…',
  );

  let missingTracks = $state<YouTubeResult[]>([]);
  let cachedIds = $state<Set<string>>(new Set());
  let downloadingIds = $state<Map<string, number>>(new Map());
  let checking = $state(false);
  let checkDone = $state(false);

  $effect(() => {
    loadAlbum(data.albumId);
  });

  async function loadAlbum(id: string) {
    loading = true;
    missingTracks = [];
    checkDone = false;
    context = null;
    wikiExpanded = false;
    try {
      const data = await subsonic.getAlbum(id);
      album = data.album;
      songs = data.songs;
      refreshSaved(id);
      const art = artFor(data.album);
      if (art) coverUrl = await coverArtUrl(art, 500);
      api.getAlbumContext(data.album.artist, data.album.name)
        .then((c) => { context = c.found && (c.wiki || c.tags.length > 0) ? c : null; })
        .catch(() => { context = null; });
      // Fire YouTube check in the background — don't block render
      checkMissingTracks(data.album, data.songs);
      subsonic.getPlaylistMembership()
        .then((m) => { playlistsBySong = m; })
        .catch(() => { playlistsBySong = new Map(); });
    } catch {
      album = null;
      songs = [];
    } finally {
      loading = false;
    }
  }

  function artFor(al: Album): string | undefined {
    return al.coverArt ?? (hasCoverOverride(al.id) ? `al-${al.id}` : undefined);
  }

  async function refreshCover() {
    if (!album) return;
    const art = artFor(album);
    if (!art) return;
    coverUrl = await coverArtUrl(art, 500);
    refreshCurrentArt(album.id);
  }

  async function checkMissingTracks(al: Album, localSongs: Song[]) {
    checking = true;
    try {
      const [ytTracks, cached] = await Promise.all([
        api.getYouTubeAlbumTracks(al.artist, al.name),
        api.getCachedIds(),
      ]);
      cachedIds = new Set(cached);
      const localTitles = localSongs.map((s) => normalizeTitle(s.title));
      missingTracks = ytTracks.filter(
        (yt) => !localTitles.some((local) => titlesMatch(local, normalizeTitle(yt.title)))
      );
    } catch {
      // non-fatal
    } finally {
      checking = false;
      checkDone = true;
    }
  }

  function normalizeTitle(title: string): string {
    return title
      .toLowerCase()
      .replace(/\s*[([].*?[)\]]/g, '')
      .replace(/\s*-\s*(remaster(ed)?|official|audio|video|lyrics?|hd|hq|mono|stereo).*$/i, '')
      .trim();
  }

  function titlesMatch(a: string, b: string): boolean {
    if (a === b) return true;
    // one contains the other (handles "Artist - Title" vs "Title")
    return a.includes(b) || b.includes(a);
  }

  async function cacheTrack(result: YouTubeResult) {
    try {
      const resp = await api.startDownload(result.url, result.youtube_id, result.title, result.artist, album?.name);
      if (resp.already_cached) {
        cachedIds = new Set([...cachedIds, result.youtube_id]);
      } else {
        downloadingIds = new Map([...downloadingIds, [result.youtube_id, resp.download_id]]);
        pollDownload(result.youtube_id, resp.download_id);
      }
      autoFixArmed = true;
    } catch {
      // ignore
    }
  }

  async function cacheAll() {
    for (const track of missingTracks) {
      if (!cachedIds.has(track.youtube_id) && !downloadingIds.has(track.youtube_id)) {
        await cacheTrack(track);
      }
    }
    maybeAutoFixOrder();
  }

  async function pollDownload(ytId: string, dlId: number) {
    const interval = setInterval(async () => {
      try {
        const status = await api.getDownloadStatus(dlId);
        if (status.status === 'completed') {
          clearInterval(interval);
          downloadingIds.delete(ytId);
          downloadingIds = new Map(downloadingIds);
          cachedIds = new Set([...cachedIds, ytId]);
          maybeAutoFixOrder();
        } else if (status.status === 'failed') {
          clearInterval(interval);
          downloadingIds.delete(ytId);
          downloadingIds = new Map(downloadingIds);
          maybeAutoFixOrder();
        }
      } catch {
        clearInterval(interval);
      }
    }, 2000);
  }

  function formatDuration(seconds: number): string {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  let reorderMode = $state(false);
  let reorderedSongs = $state<Song[]>([]);
  let dragFrom = $state<number | null>(null);
  let dragOver = $state<number | null>(null);
  let reorderSaving = $state(false);
  let reorderResult = $state<string | null>(null);

  let fixing = $state(false);
  let fixResult = $state<string | null>(null);
  let autoFixArmed = $state(false);

  async function maybeAutoFixOrder() {
    if (!autoFixArmed || fixing) return;
    if (downloadingIds.size > 0) return;
    autoFixArmed = false;
    await autoFixOrder();
  }

  async function autoFixOrder() {
    if (!album) return;
    fixing = true;
    fixResult = null;
    try {
      let refTitles: string[] = [];
      const mbTracks = await api.albumTrackOrder(album.artist, album.name);
      if (mbTracks.length) {
        refTitles = mbTracks.sort((a, b) => a.rank - b.rank).map((t) => t.title);
      } else {
        const ytTracks = await api.getYouTubeAlbumTracks(album.artist, album.name);
        refTitles = ytTracks.map((t) => t.title);
      }
      if (!refTitles.length) return;
      const tracks = refTitles.map((title, i) => ({ title, track_number: i + 1 }));
      const r = await api.reorderAlbum(album.name, album.artist, tracks);
      if (r.updated > 0) {
        fixResult = `Auto-fixed order for ${r.updated} track${r.updated !== 1 ? 's' : ''}.`;
        // Refresh once Navidrome has had a moment to re-scan
        setTimeout(() => album && loadAlbum(album.id), 2000);
      }
    } catch {
      // silent — user can still hit "Fix track order" manually
    } finally {
      fixing = false;
    }
  }

  async function fixOrderFromYouTube() {
    if (!album) return;
    fixing = true;
    fixResult = null;
    try {
      // MusicBrainz first (matches names from AcousticID retag), fall back to YTM
      let refTitles: string[] = [];
      const mbTracks = await api.albumTrackOrder(album.artist, album.name);
      if (mbTracks.length) {
        refTitles = mbTracks.sort((a, b) => a.rank - b.rank).map((t) => t.title);
      } else {
        const ytTracks = await api.getYouTubeAlbumTracks(album.artist, album.name);
        refTitles = ytTracks.map((t) => t.title);
      }

      if (!refTitles.length) {
        fixResult = 'Album not found on MusicBrainz or YouTube Music.';
        return;
      }

      const ordered: Song[] = [];
      const unmatched = [...songs];
      for (const refTitle of refTitles) {
        const refNorm = normalizeTitle(refTitle);
        const idx = unmatched.findIndex((s) => titlesMatch(normalizeTitle(s.title), refNorm));
        if (idx !== -1) ordered.push(unmatched.splice(idx, 1)[0]);
      }
      ordered.push(...unmatched);

      const tracks = ordered.map((s, i) => ({ title: s.title, track_number: i + 1 }));
      const r = await api.reorderAlbum(album.name, album.artist, tracks);
      if (r.updated === 0) {
        fixResult = `No tracks updated. ${r.errors.join(', ')}`;
      } else {
        fixResult = `Fixed order for ${r.updated} track${r.updated !== 1 ? 's' : ''}.`;
        songs = [...ordered];
      }
    } catch (e) {
      fixResult = `Error: ${errorMessage(e)}`;
    } finally {
      fixing = false;
    }
  }

  function enterReorder() {
    reorderedSongs = [...songs];
    reorderMode = true;
    reorderResult = null;
  }

  function cancelReorder() {
    reorderMode = false;
    reorderedSongs = [];
    dragFrom = null;
    dragOver = null;
    reorderResult = null;
  }

  function onDragStart(i: number) {
    dragFrom = i;
  }

  function onDragOver(e: DragEvent, i: number) {
    e.preventDefault();
    dragOver = i;
  }

  function onDrop(i: number) {
    if (dragFrom === null || dragFrom === i) {
      dragFrom = null;
      dragOver = null;
      return;
    }
    const arr = [...reorderedSongs];
    const [item] = arr.splice(dragFrom, 1);
    arr.splice(i, 0, item);
    reorderedSongs = arr;
    dragFrom = null;
    dragOver = null;
  }

  function onDragEnd() {
    dragFrom = null;
    dragOver = null;
  }

  async function saveOrder() {
    if (!album) return;
    const tracks = reorderedSongs.map((s, i) => ({ title: s.title, track_number: i + 1 }));
    reorderSaving = true;
    reorderResult = null;
    try {
      const r = await api.reorderAlbum(album.name, album.artist, tracks);
      if (r.errors.length && r.updated === 0) {
        reorderResult = `Error: ${r.errors.join(', ')}`;
      } else {
        reorderResult = r.errors.length
          ? `Saved ${r.updated} tracks. Warnings: ${r.errors.join(', ')}`
          : `Saved order for ${r.updated} track${r.updated !== 1 ? 's' : ''}.`;
        songs = [...reorderedSongs];
        reorderMode = false;
      }
    } catch (e) {
      reorderResult = `Error: ${errorMessage(e)}`;
    } finally {
      reorderSaving = false;
    }
  }
</script>

<div class="album-page">
  {#if loading}
    <p class="loading-text">Loading...</p>
  {:else if album}
    <div class="album-header">
      {#snippet art()}
        {#if coverUrl}
          <img src={coverUrl} alt={album!.name} class="album-cover" />
        {:else}
          <div class="album-cover placeholder">
            <svg viewBox="0 0 24 24" width="64" height="64" fill="var(--text-subdued)"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55C7.79 13 6 14.79 6 17s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>
          </div>
        {/if}
      {/snippet}
      {#if $isGuest}
        {@render art()}
      {:else}
        <button class="cover-btn" title="Change album art" aria-label="Change album art" onclick={() => (coverPicker = true)}>
          {@render art()}
          <span class="cover-edit">Change art</span>
        </button>
      {/if}
      <div class="album-info">
        <span class="album-type">Album</span>
        <h1 class="album-name">{album.name}</h1>
        <div class="album-meta">
          <a href="/library/artist/{album.artistId}" class="album-artist-link">{album.artist}</a>
          {#if album.year} &middot; {album.year}{/if}
          &middot; {album.songCount} song{album.songCount !== 1 ? 's' : ''}
        </div>
        {#if !selecting && songs.length > 0}
          <div class="album-actions">
            <button class="merge-btn" onclick={startSelecting} disabled={unsaved.length === 0}>
              <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
              {unsaved.length === 0 ? 'Saved offline' : 'Save offline'}
            </button>
          </div>
        {/if}
        {#if selecting}
          <div class="offline-bar">
            <span>{selected.size} selected{#if selectedBytes > 0} &middot; {formatBytes(selectedBytes)}{/if}</span>
            <button class="merge-btn" onclick={() => (selected = new Set(unsaved.map((s) => s.id)))}>Select all</button>
            <button class="modal-cancel" onclick={stopSelecting}>Cancel</button>
            <button class="modal-confirm" onclick={() => (confirmSave = true)} disabled={selected.size === 0}>Save…</button>
          </div>
        {/if}
        {#if saveResult && !saving}
          <p class="fix-result">
            {#if saveResult.quotaExceeded}Device storage is full. {saveResult.saved} saved.
            {:else if saveResult.failed.length}{saveResult.failed.length} track{saveResult.failed.length !== 1 ? 's' : ''} failed to download. {saveResult.saved} saved.
            {:else if saveResult.saved === 0}Nothing new to save.
            {/if}
          </p>
        {/if}
        {#if !$isGuest}
          <div class="album-actions">
            <button class="merge-btn" onclick={openMergeModal} title="Merge duplicate albums into this one">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M17 20.41 18.41 19 15 15.59 13.59 17 17 20.41zM7.5 8H11v5.59L5.59 19 7 20.41l6-6V8h3.5L12 3.5 7.5 8z"/></svg>
              Merge duplicates
            </button>
            {#if songs.length > 1}
              <button class="merge-btn" onclick={enterReorder}>
                <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M3 15h18v-2H3v2zm0 4h18v-2H3v2zm0-8h18V9H3v2zm0-6v2h18V5H3z"/></svg>
                Reorder tracks
              </button>
              <button class="merge-btn" onclick={fixOrderFromYouTube} disabled={fixing}>
                {#if fixing}
                  <svg class="spin" viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/></svg>
                  Fixing…
                {:else}
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 14l-5-5 1.41-1.41L12 14.17l7.59-7.59L21 8l-9 9z"/></svg>
                  Fix track order
                {/if}
              </button>
            {/if}
          </div>
          {#if fixResult}
            <p class="fix-result">{fixResult}</p>
          {/if}
        {/if}
      </div>
    </div>

    {#if context}
      <section class="about">
        {#if context.wiki}
          <p class="about-wiki">{wikiShown}</p>
          {#if wikiIsLong}
            <button class="link-btn" onclick={() => wikiExpanded = !wikiExpanded}>
              {wikiExpanded ? 'Show less' : 'Read more'}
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

        <p class="about-attribution">
          Info from <a href={context.url} target="_blank" rel="noopener noreferrer">{context.url.includes('wikipedia.org') ? 'Wikipedia' : 'MusicBrainz'}</a>{#if context.url.includes('wikipedia.org')}
            and <a href="https://musicbrainz.org" target="_blank" rel="noopener noreferrer">MusicBrainz</a>{/if}, CC BY-SA
        </p>
      </section>
    {/if}

    {#if reorderMode}
      <div class="reorder-list">
        {#each reorderedSongs as song, i (song.id)}
          <div
            class="reorder-row"
            class:reorder-row--dragover={dragOver === i}
            class:reorder-row--dragging={dragFrom === i}
            draggable="true"
            ondragstart={() => onDragStart(i)}
            ondragover={(e) => onDragOver(e, i)}
            ondrop={() => onDrop(i)}
            ondragend={onDragEnd}
            role="listitem"
          >
            <span class="drag-handle">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M11 18c0 1.1-.9 2-2 2s-2-.9-2-2 .9-2 2-2 2 .9 2 2zm-2-8c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0-6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm6 4c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/></svg>
            </span>
            <span class="reorder-num">{i + 1}</span>
            <div class="reorder-info">
              <div class="reorder-title">{song.title}</div>
              <div class="reorder-artist">{song.artist}</div>
            </div>
          </div>
        {/each}
      </div>
      <div class="reorder-footer">
        {#if reorderResult}
          <span class="reorder-result">{reorderResult}</span>
        {/if}
        <button class="modal-cancel" onclick={cancelReorder}>Cancel</button>
        <button class="modal-confirm" onclick={saveOrder} disabled={reorderSaving}>
          {reorderSaving ? 'Saving…' : 'Save order'}
        </button>
      </div>
    {:else}
      <TrackList {songs} {playlistsBySong} {savedIds} selectable={selecting} {selected} onToggle={toggleSelected} />
    {/if}

    {#if !$isGuest}
    <div class="check-row">
      {#if checking}
        <span class="check-status">
          <svg class="spin" viewBox="0 0 24 24" width="14" height="14" fill="var(--text-secondary)"><path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/></svg>
          Checking YouTube...
        </span>
      {:else if checkDone && missingTracks.length === 0}
        <span class="check-status check-status--done">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="var(--accent)"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>
          Album is complete
        </span>
        <button class="recheck-btn" onclick={() => album && checkMissingTracks(album, songs)}>
          Re-check
        </button>
      {:else if !checking && !checkDone}
        <button class="recheck-btn" onclick={() => album && checkMissingTracks(album, songs)}>
          Check for missing tracks
        </button>
      {:else}
        <button class="recheck-btn" onclick={() => album && checkMissingTracks(album, songs)}>
          Re-check
        </button>
      {/if}
    </div>

    {#if missingTracks.length > 0}
      <div class="missing-banner">
        <div class="missing-header">
          <div class="missing-title-row">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="var(--accent)"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>
            <span>Found {missingTracks.length} missing track{missingTracks.length !== 1 ? 's' : ''} on YouTube</span>
          </div>
          <button class="cache-all-btn" onclick={cacheAll}>Add all</button>
        </div>
        <div class="missing-tracks">
          {#each missingTracks as track, i (i)}
            <div class="missing-row">
              <div class="missing-info">
                <span class="missing-track-title">{track.title}</span>
                <span class="missing-track-meta">{formatDuration(track.duration)}</span>
              </div>
              {#if cachedIds.has(track.youtube_id)}
                <span class="cached-badge">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="var(--accent)"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>
                  Added
                </span>
              {:else if downloadingIds.has(track.youtube_id)}
                <span class="downloading-badge">
                  <svg class="spin" viewBox="0 0 24 24" width="13" height="13" fill="var(--text-secondary)"><path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/></svg>
                  Adding...
                </span>
              {:else}
                <button class="add-btn" onclick={() => cacheTrack(track)}>Add</button>
              {/if}
            </div>
          {/each}
        </div>
      </div>
    {/if}
    {/if}

    <RelatedAlbums {album} />
  {/if}
</div>

{#if mergeOpen}
  <div class="modal-backdrop" onclick={(e) => e.target === e.currentTarget && (mergeOpen = false)} role="presentation">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="merge-title" tabindex="-1">
      <div class="modal-header">
        <div>
          <h2 class="modal-title" id="merge-title">Merge into "{album?.name}"</h2>
          <p class="modal-sub">Selected albums' tracks will be retagged to match this album.</p>
        </div>
        <button class="modal-close" aria-label="Close" onclick={() => (mergeOpen = false)}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
        </button>
      </div>

      <input
        class="modal-search"
        type="text"
        placeholder="Filter albums…"
        bind:value={mergeFilter}
      />

      <div class="modal-list">
        {#if mergeLoading}
          <p class="modal-status">Loading albums…</p>
        {:else if mergeFiltered.length === 0}
          <p class="modal-status">No albums found.</p>
        {:else}
          {#each mergeFiltered as al (al.id)}
            <label class="modal-row" class:modal-row--selected={mergeSelected.has(al.id)}>
              <input type="checkbox" checked={mergeSelected.has(al.id)} onchange={() => toggleMerge(al.id)} />
              <div class="modal-row-info">
                <span class="modal-row-name">{al.name}</span>
                <span class="modal-row-artist">{al.artist} &middot; {al.songCount} track{al.songCount !== 1 ? 's' : ''}</span>
              </div>
            </label>
          {/each}
        {/if}
      </div>

      {#if mergeResult}
        <p class="modal-result">{mergeResult}</p>
      {/if}

      <div class="modal-footer">
        <button class="modal-cancel" onclick={() => (mergeOpen = false)}>Cancel</button>
        <button
          class="modal-confirm"
          onclick={confirmMerge}
          disabled={mergeSelected.size === 0 || merging}
        >
          {merging ? 'Merging…' : `Merge ${mergeSelected.size > 0 ? mergeSelected.size + ' album' + (mergeSelected.size !== 1 ? 's' : '') : ''}`}
        </button>
      </div>
    </div>
  </div>
{/if}

{#if confirmSave}
  <div class="modal-backdrop" onclick={(e) => e.target === e.currentTarget && !saving && (confirmSave = false)} role="presentation">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="save-title" tabindex="-1">
      <div class="modal-header">
        <div>
          <h2 class="modal-title" id="save-title">Save {selected.size} track{selected.size !== 1 ? 's' : ''} offline?</h2>
          <p class="modal-sub">
            {#if selectedBytes > 0}About {formatBytes(selectedBytes)} will be stored on this device.{:else}They will be stored on this device.{/if}
            They stay playable without a connection.
          </p>
        </div>
      </div>
      {#if saving}
        <progress max={saveProgress.total} value={saveProgress.done}></progress>
        <p class="modal-status">{saveProgress.done} / {saveProgress.total}</p>
      {/if}
      <div class="modal-footer">
        {#if saving}
          <button class="modal-cancel" onclick={cancelSave}>Stop</button>
        {:else}
          <button class="modal-cancel" onclick={() => (confirmSave = false)}>Back</button>
          <button class="modal-confirm" onclick={runSave}>Save</button>
        {/if}
      </div>
    </div>
  </div>
{/if}

{#if coverPicker && album}
  <CoverPickerModal
    albumId={album.id}
    artist={album.artist}
    album={album.name}
    onclose={() => (coverPicker = false)}
    onchange={refreshCover}
  />
{/if}

<style>
  .offline-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
    font-size: 13px;
    color: var(--text-secondary);
  }

  progress {
    width: 100%;
    accent-color: var(--accent);
  }

  .cover-btn {
    position: relative;
    padding: 0;
    background: none;
    border: none;
    flex-shrink: 0;
    border-radius: 8px;
    overflow: hidden;
    display: block;
  }

  .cover-edit {
    position: absolute;
    inset: auto 0 0 0;
    padding: 8px;
    background: color-mix(in srgb, var(--black) 70%, transparent);
    color: var(--white);
    font-size: 12px;
    font-weight: 600;
    opacity: 0;
    transition: opacity 0.15s;
  }

  .cover-btn:hover .cover-edit,
  .cover-btn:focus-visible .cover-edit {
    opacity: 1;
  }

  .album-page {
    max-width: 900px;
  }

  .about {
    background: var(--bg-secondary);
    border-radius: 8px;
    padding: 20px;
    margin-bottom: 28px;
  }

  .about-wiki {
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

  .about-attribution {
    font-size: 11px;
    color: var(--text-subdued);
    margin-top: 16px;
  }

  .about-attribution a { color: var(--text-subdued); text-decoration: underline; }
  .about-attribution a:hover { color: var(--text-secondary); }

  .album-header {
    display: flex;
    gap: 24px;
    align-items: flex-end;
    margin-bottom: 32px;
  }

  .album-cover {
    width: 200px;
    height: 200px;
    border-radius: 8px;
    object-fit: cover;
    flex-shrink: 0;
    box-shadow: 0 8px 24px color-mix(in srgb, var(--black) 50%, transparent);
  }

  .album-cover.placeholder {
    background: var(--bg-elevated);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .album-info {
    min-width: 0;
  }

  .album-type {
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  .album-name {
    font-size: 36px;
    font-weight: 800;
    margin: 8px 0;
    line-height: 1.1;
  }

  .album-meta {
    font-size: 14px;
    color: var(--text-secondary);
  }

  .album-artist-link {
    color: var(--text-primary);
    font-weight: 600;
  }

  .album-artist-link:hover {
    text-decoration: underline;
  }

  .check-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 0 4px;
  }

  .check-status {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    color: var(--text-secondary);
  }

  .check-status--done {
    color: var(--accent);
  }

  .recheck-btn {
    padding: 5px 14px;
    background: transparent;
    border: 1px solid var(--text-secondary);
    border-radius: 12px;
    color: var(--text-secondary);
    font-size: 12px;
    font-weight: 600;
    transition: all 0.15s;
  }

  .recheck-btn:hover {
    border-color: var(--text-primary);
    color: var(--text-primary);
  }

  .missing-banner {
    margin-top: 32px;
    border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
    border-radius: 10px;
    overflow: hidden;
  }

  .missing-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 16px;
    background: color-mix(in srgb, var(--accent) 10%, transparent);
  }

  .missing-title-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-primary);
  }

  .cache-all-btn {
    padding: 6px 16px;
    background: var(--accent);
    border: none;
    border-radius: 14px;
    color: var(--on-accent);
    font-size: 12px;
    font-weight: 700;
    transition: opacity 0.15s;
  }

  .cache-all-btn:hover {
    opacity: 0.85;
  }

  .missing-tracks {
    display: flex;
    flex-direction: column;
  }

  .missing-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 16px;
    border-top: 1px solid var(--border);
  }

  .missing-info {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    flex: 1;
  }

  .missing-track-title {
    font-size: 14px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .missing-track-meta {
    font-size: 12px;
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  .add-btn {
    padding: 5px 14px;
    background: transparent;
    border: 1px solid var(--text-secondary);
    border-radius: 12px;
    color: var(--text-primary);
    font-size: 12px;
    font-weight: 600;
    flex-shrink: 0;
    transition: all 0.15s;
  }

  .add-btn:hover {
    border-color: var(--text-primary);
  }

  .cached-badge {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    color: var(--accent);
    font-weight: 600;
    flex-shrink: 0;
  }

  .downloading-badge {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  .loading-text {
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

  .album-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 10px;
  }

  .merge-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 12px;
    background: transparent;
    border: 1px solid var(--text-subdued);
    border-radius: 12px;
    color: var(--text-subdued);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: color 0.15s, border-color 0.15s;
  }

  .merge-btn:hover {
    color: var(--text-primary);
    border-color: var(--text-secondary);
  }

  .reorder-list {
    display: flex;
    flex-direction: column;
    margin-bottom: 8px;
  }

  .reorder-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 8px 8px 12px;
    border-radius: 4px;
    cursor: grab;
    transition: background 0.1s, opacity 0.15s;
    border: 1px solid transparent;
  }

  .reorder-row:hover {
    background: var(--bg-elevated);
  }

  .reorder-row--dragover {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 8%, transparent);
  }

  .reorder-row--dragging {
    opacity: 0.4;
  }

  .drag-handle {
    color: var(--text-subdued);
    flex-shrink: 0;
    cursor: grab;
  }

  .reorder-num {
    width: 24px;
    text-align: center;
    font-size: 14px;
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  .reorder-info {
    flex: 1;
    min-width: 0;
  }

  .reorder-title {
    font-size: 14px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .reorder-artist {
    font-size: 12px;
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .reorder-footer {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 0 16px;
    flex-wrap: wrap;
  }

  .reorder-result {
    font-size: 12px;
    color: var(--text-secondary);
    flex: 1;
  }

  .fix-result {
    font-size: 12px;
    color: var(--text-secondary);
    margin: 4px 0 0;
  }

  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in srgb, var(--black) 70%, transparent);
    z-index: 200;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
  }

  .modal {
    background: var(--bg-elevated);
    border-radius: 12px;
    width: 100%;
    max-width: 520px;
    max-height: 80vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .modal-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    padding: 20px 20px 12px;
    gap: 12px;
  }

  .modal-title {
    font-size: 16px;
    font-weight: 700;
    margin: 0 0 4px;
  }

  .modal-sub {
    font-size: 12px;
    color: var(--text-secondary);
    margin: 0;
  }

  .modal-close {
    background: none;
    border: none;
    color: var(--text-secondary);
    cursor: pointer;
    flex-shrink: 0;
    padding: 2px;
  }

  .modal-close:hover {
    color: var(--text-primary);
  }

  .modal-search {
    margin: 0 16px 8px;
    padding: 8px 12px;
    background: var(--bg-secondary);
    border: 1px solid var(--border);
    border-radius: 8px;
    color: var(--text-primary);
    font-size: 13px;
    outline: none;
  }

  .modal-search:focus {
    border-color: var(--text-secondary);
  }

  .modal-list {
    flex: 1;
    overflow-y: auto;
    padding: 0 8px;
  }

  .modal-status {
    font-size: 13px;
    color: var(--text-secondary);
    padding: 16px;
    text-align: center;
  }

  .modal-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border-radius: 6px;
    cursor: pointer;
    transition: background 0.1s;
  }

  .modal-row:hover {
    background: var(--bg-secondary);
  }

  .modal-row--selected {
    background: color-mix(in srgb, var(--accent) 10%, transparent);
  }

  .modal-row input[type='checkbox'] {
    flex-shrink: 0;
    accent-color: var(--accent);
    width: 15px;
    height: 15px;
  }

  .modal-row-info {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .modal-row-name {
    font-size: 13px;
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .modal-row-artist {
    font-size: 11px;
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .modal-result {
    font-size: 12px;
    color: var(--accent);
    padding: 8px 20px 0;
    margin: 0;
  }

  .modal-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 16px 20px;
  }

  .modal-cancel {
    padding: 7px 18px;
    background: transparent;
    border: 1px solid var(--text-secondary);
    border-radius: 14px;
    color: var(--text-secondary);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .modal-cancel:hover {
    border-color: var(--text-primary);
    color: var(--text-primary);
  }

  .modal-confirm {
    padding: 7px 18px;
    background: var(--accent);
    border: none;
    border-radius: 14px;
    color: var(--on-accent);
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    transition: opacity 0.15s;
  }

  .modal-confirm:hover:not(:disabled) {
    opacity: 0.85;
  }

  .modal-confirm:disabled {
    opacity: 0.4;
    cursor: default;
  }

  @media (max-width: 768px) {
    .album-header {
      flex-direction: column;
      align-items: center;
      text-align: center;
    }
    .album-cover {
      width: 180px;
      height: 180px;
    }
    .album-name {
      font-size: 24px;
    }
  }
</style>
