<script lang="ts">
  import {
    currentTrack, isPlaying, currentTime, duration, volume,
    shuffle, loop, togglePlay, seek, seekOnActiveDevice, setVolume,
    playNext, playPrev, toggleShuffle, cycleLoop, formatTime,
    queue, activeDeviceId, localDeviceId, claimPlayback,
  } from '#lib/stores/player';
  import { otherDevices } from '#lib/stores/devices';
  import { showFullscreenPlayer, artModeActive, artExpandRequested, autoDJToast } from '#lib/stores/ui';
  import { autoDJActive, visCyclingPaused, visCycleInterval } from '#lib/stores/autodj';
  import { onDestroy } from 'svelte';
  import { fade } from 'svelte/transition';
  import { goto } from '$app/navigation';
  import { dragBar } from '#lib/dragBar';
  import QueuePanel from './QueuePanel.svelte';
  import AutoDJPanel from './AutoDJPanel.svelte';
  import { visMode, type VisMode, getVisTap, resumeContext } from '#lib/stores/visualizer';
  import { startMilkdrop, type Milkdrop } from '#lib/milkdrop';

  let tab = $state<'playing' | 'queue'>('playing');

  const isActivePlayer = $derived(!$activeDeviceId || $activeDeviceId === $localDeviceId);
  const activeDeviceName = $derived(
    $otherDevices.find((d) => d.device_id === $activeDeviceId)?.device_name ?? 'another device'
  );

  let seeking = $state(false);
  let seekPct = $state(0);

  let progress = $derived(
    seeking ? seekPct * 100 : $duration > 0 ? ($currentTime / $duration) * 100 : 0
  );

  const elapsed = $derived(seeking ? seekPct * $duration : $currentTime);
  const remaining = $derived(Math.max(0, $duration - elapsed));

  let titleEl: HTMLDivElement | undefined = $state();
  let titleShift = $state(0);

  $effect(() => {
    void $currentTrack?.title;
    const el = titleEl;
    if (!el) return;
    const measure = () => { titleShift = Math.max(0, el.scrollWidth - el.clientWidth); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  });

  let volumeBeforeMute = 0.5;
  function toggleMute() {
    if ($volume > 0) {
      volumeBeforeMute = $volume;
      setVolume(0);
    } else {
      setVolume(volumeBeforeMute);
    }
  }

  let showVisMore = $state(false);

  function commitSeek(p: number) {
    seeking = false;
    const t = p * $duration;
    if (isActivePlayer) {
      seek(t);
    } else {
      seekOnActiveDevice(t);
    }
  }

  function close() {
    // Leaving the player always leaves browser fullscreen / art mode too —
    // otherwise the close button strands the user in fullscreen.
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    artExpanded = false;
    showFullscreenPlayer.set(false);
  }

  // Swipe down to close
  let touchStartY = 0;
  function onTouchStart(e: TouchEvent) {
    touchStartY = e.touches[0].clientY;
  }
  function onTouchEnd(e: TouchEvent) {
    const dy = e.changedTouches[0].clientY - touchStartY;
    if (dy > 80) close();
  }

  let artExpanded = $state(false);

  const VIS_MODES: VisMode[] = ['off', 'pan', 'milkdrop'];
  const VIS_LABELS: Record<VisMode, string> = { off: 'Art', pan: 'Pan', milkdrop: 'Milkdrop' };

  // Visualizer state
  let visCanvas: HTMLCanvasElement | undefined = $state();
  let artImg: HTMLImageElement | undefined = $state();
  let imgNaturalW = $state(0);
  let imgNaturalH = $state(0);
  let milkdrop: Milkdrop | null = null;

  let titleCardVisible = $state(false);
  let titleCardTimer: ReturnType<typeof setTimeout> | null = null;

  // Auto-hide controls in art-mode after 2s of no mouse/touch movement
  let controlsVisible = $state(true);
  let hideTimer: ReturnType<typeof setTimeout> | null = null;

  function showControls() {
    controlsVisible = true;
    if (hideTimer) clearTimeout(hideTimer);
    if (artExpanded) {
      hideTimer = setTimeout(() => { controlsVisible = false; }, 2000);
    }
  }

  $effect(() => {
    if (artExpanded) {
      showControls();
    } else {
      controlsVisible = true;
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    }
  });

  $effect(() => { artModeActive.set(artExpanded); });

  // If the overlay unmounts while in art mode (close, navigation), make sure
  // art-mode state and browser fullscreen don't outlive it — a stale
  // artModeActive leaves device polling stuck on the slow 5s interval.
  onDestroy(() => {
    artModeActive.set(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  });

  // Tick currentTime forward every 250ms when watching another device play,
  // so the progress bar advances smoothly between 1s device polls.
  $effect(() => {
    if (isActivePlayer) return; // active device drives its own timeupdate events
    const interval = setInterval(() => {
      if ($isPlaying) return; // active device is paused on this device too
      // Advance if another device is playing
      const activeSession = $otherDevices.find((d) => d.device_id === $activeDeviceId);
      if (activeSession?.is_playing) {
        currentTime.update((t) => Math.min(t + 0.25, $duration || Infinity));
      }
    }, 250);
    return () => clearInterval(interval);
  });

  // Persists the last successfully loaded art URL so old art shows while new art loads
  let displayedCoverUrl = $state<string | undefined>(undefined);

  $effect(() => {
    const src = $currentTrack?.hqCoverUrl ?? $currentTrack?.coverUrl;
    if (!src) return;
    const img = new Image();
    img.onload = () => { displayedCoverUrl = src; };
    img.src = src;
  });

  const hasArt = $derived(!!displayedCoverUrl);
  const isCanvasMode = $derived($visMode === 'milkdrop');

  // React to external requests to enter art mode (e.g. from Auto DJ toggle)
  $effect(() => {
    if ($artExpandRequested > 0 && hasArt) expandArt();
  });

  // Pan direction: horizontal if art is wider relative to viewport than viewport itself
  const panHorizontal = $derived(
    imgNaturalW > 0 && imgNaturalH > 0 &&
    (imgNaturalW / imgNaturalH) > (typeof window !== 'undefined' ? window.innerWidth / window.innerHeight : 1)
  );

  // Load natural dimensions for pan direction detection
  $effect(() => {
    const src = displayedCoverUrl;
    if (!src) return;
    const img = new Image();
    img.onload = () => {
      imgNaturalW = img.naturalWidth;
      imgNaturalH = img.naturalHeight;
    };
    img.src = src;
  });

  $effect(() => {
    if (!artExpanded || $visMode !== 'milkdrop' || !visCanvas) return;
    const canvas = visCanvas;
    let alive = true;
    let handle: Milkdrop | null = null;
    function size() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      handle?.resize(canvas.width, canvas.height);
    }
    size();
    window.addEventListener('resize', size);
    resumeContext();
    const tap = getVisTap();
    if (tap) {
      startMilkdrop(canvas, tap.ctx, tap.node).then((m) => {
        if (!alive) { m.destroy(); return; }
        handle = m;
        milkdrop = m;
      }).catch((e) => console.error('milkdrop failed to start', e));
    }
    return () => {
      alive = false;
      window.removeEventListener('resize', size);
      handle?.destroy();
      milkdrop = null;
    };
  });

  $effect(() => {
    if (!artExpanded || $visMode !== 'milkdrop' || $visCyclingPaused) return;
    const interval = $visCycleInterval;
    if (interval === 'track') {
      let first = true;
      return currentTrack.subscribe(() => {
        if (first) { first = false; return; }
        milkdrop?.next();
      });
    }
    const timer = setInterval(() => milkdrop?.next(), parseInt(interval) * 1000);
    return () => clearInterval(timer);
  });

  // Title card: show on track change, auto-hide after 4s
  $effect(() => {
    if (!$currentTrack || !artExpanded) return;
    titleCardVisible = true;
    if (titleCardTimer) clearTimeout(titleCardTimer);
    titleCardTimer = setTimeout(() => { titleCardVisible = false; }, 4000);
  });

  function expandArt() {
    if (!hasArt) return;
    artExpanded = true;
    document.documentElement.requestFullscreen?.().catch(() => {});
  }

  function collapseArt() {
    artExpanded = false;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

  // Sync artExpanded when browser exits fullscreen via Esc or other means
  $effect(() => {
    function onFullscreenChange() {
      if (!document.fullscreenElement && artExpanded) artExpanded = false;
    }
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  });

  // Esc key exits art mode
  $effect(() => {
    if (!artExpanded) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') collapseArt();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="fs-overlay"
  class:art-mode={artExpanded}
  class:ui-hidden={artExpanded && !controlsVisible}
  ontouchstart={onTouchStart}
  ontouchend={onTouchEnd}
  onmousemove={showControls}
  ontouchmove={showControls}
>

  <!-- Full-screen art background (art-mode only) — clicking it collapses -->
  {#if artExpanded && displayedCoverUrl}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div class="fs-art-bg-wrap" onclick={collapseArt}>
      <!-- Title card -->
      {#if titleCardVisible && $currentTrack}
        <div class="title-card">
          <div class="tc-artist">{$currentTrack.artist}</div>
          <div class="tc-title">{$currentTrack.title}</div>
        </div>
      {/if}

      <img
        class="fs-art-bg"
        class:vis-pan={$visMode === 'pan'}
        class:vis-pan-h={$visMode === 'pan' && panHorizontal}
        class:vis-pan-v={$visMode === 'pan' && !panHorizontal}
        class:vis-hidden={isCanvasMode}
        src={displayedCoverUrl}
        alt=""
        bind:this={artImg}
      />
      {#if isCanvasMode}
        <canvas class="fs-vis-canvas" bind:this={visCanvas}></canvas>
      {/if}
    </div>
  {/if}

  {#if !artExpanded && displayedCoverUrl}
    <div class="fs-ambient" aria-hidden="true">
      {#key displayedCoverUrl}
        <img src={displayedCoverUrl} alt="" transition:fade={{ duration: 700 }} />
      {/key}
    </div>
  {/if}

  <!-- Header -->
  <div class="fs-header">
    <button class="fs-close" onclick={close} title="Close">
      <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z"/></svg>
    </button>
    {#if !artExpanded}
    <div class="fs-tabs">
      <button class="fs-tab" class:active={tab === 'playing'} onclick={() => tab = 'playing'}>Now Playing</button>
      <button class="fs-tab" class:active={tab === 'queue'} onclick={() => tab = 'queue'}>Queue {#if $queue.length > 0}<span class="fs-tab-count">{$queue.length}</span>{/if}</button>
    </div>
    {:else}
    <div style="width: 0"></div>
    {/if}
    {#if artExpanded}
      <div class="fs-header-right">
        {#if $autoDJActive}
          <div class="autodj-badge">AUTO DJ</div>
        {/if}
        <!-- Collapse art button in art-mode -->
        <button class="fs-collapse-art" onclick={collapseArt} title="Exit art view">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/></svg>
        </button>
      </div>
    {:else}
      <div style="width: 36px"></div>
    {/if}
  </div>

  {#if $currentTrack}
  <div class="fs-body">

    <!-- Player panel (hidden on mobile when queue tab active) -->
    <div class="fs-player-panel" class:mobile-hidden={tab === 'queue'}>

      <!-- Album art square (hidden in art-mode — art is the background instead) -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <div class="fs-art-wrap" class:has-art={hasArt} class:playing={$isPlaying} onclick={expandArt}>
        {#if displayedCoverUrl}
          <img src={displayedCoverUrl} alt="" class="fs-art" />
        {:else}
          <div class="fs-art placeholder">
            <svg viewBox="0 0 24 24" width="72" height="72" fill="none" stroke="var(--text-subdued)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
          </div>
        {/if}
      </div>

      <!-- Visualizer mode picker (art-mode only) -->
      {#if artExpanded}
        <div class="vis-picker">
          <div class="vis-segment" role="group" aria-label="Visualizer mode">
            {#each VIS_MODES as m (m)}
              <button
                class="vis-mode-btn"
                class:active={$visMode === m}
                aria-pressed={$visMode === m}
                onclick={(e) => { e.stopPropagation(); visMode.set(m); }}
              >{VIS_LABELS[m]}</button>
            {/each}
            {#if $visMode === 'milkdrop'}
              <button
                class="vis-mode-btn vis-more"
                class:active={showVisMore}
                aria-expanded={showVisMore}
                title="More options"
                onclick={(e) => { e.stopPropagation(); showVisMore = !showVisMore; }}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>
              </button>
            {/if}
          </div>
          {#if $visMode === 'milkdrop' && showVisMore}
            <div class="vis-segment" transition:fade={{ duration: 150 }}>
              <button
                class="vis-mode-btn"
                onclick={(e) => { e.stopPropagation(); milkdrop?.next(); }}
                title="Next preset"
              >Next</button>
              <button
                class="vis-mode-btn"
                class:active={!$visCyclingPaused}
                aria-pressed={!$visCyclingPaused}
                onclick={(e) => { e.stopPropagation(); visCyclingPaused.update((v) => !v); }}
                title={$visCyclingPaused ? 'Resume vis cycling' : 'Pause vis cycling'}
              >Cycle</button>
            </div>
          {/if}
        </div>
      {/if}

      <!-- Track info -->
      <div class="fs-info">
        <div class="fs-title" class:overflowing={titleShift > 0} bind:this={titleEl}>
          <span
            class:scrolling={titleShift > 0}
            style="--shift: -{titleShift}px; --dur: {4 + titleShift / 30}s"
          >{$currentTrack.title}</span>
        </div>
        {#if $currentTrack.artistId}
          <button class="fs-artist fs-artist--link" onclick={() => { close(); goto(`/library/artist/${$currentTrack!.artistId}`); }}>
            {$currentTrack.artist}
          </button>
        {:else}
          <div class="fs-artist">{$currentTrack.artist}</div>
        {/if}
        {#if !isActivePlayer}
          <div class="fs-ownership">
            <span>Playing on <strong>{activeDeviceName}</strong></span>
            <button class="fs-play-here-btn" onclick={claimPlayback}>Play here</button>
          </div>
        {/if}
      </div>

      <!-- Progress -->
      <div class="fs-progress-section">
        <div
          class="fs-progress-bar"
          use:dragBar={{
            onDrag: (p) => { seeking = true; seekPct = p; },
            onCommit: commitSeek,
            onCancel: () => { seeking = false; }
          }}
        >
          <div class="fs-progress-fill" class:seeking style="width: {progress}%">
            <div class="fs-progress-thumb"></div>
          </div>
        </div>
        <div class="fs-times">
          <span>{formatTime(elapsed)}</span>
          <span>-{formatTime(remaining)}</span>
        </div>
      </div>

      <!-- Controls -->
      <div class="fs-controls">
        <button class="fs-mode-btn" class:active={$shuffle} aria-pressed={$shuffle} onclick={toggleShuffle} title="Shuffle">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/><path d="m15 15 6 6"/><path d="m4 4 5 5"/></svg>
        </button>
        <button class="fs-btn" onclick={playPrev} title="Previous">
          <svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 6.5v11L10 12z"/><path d="M6 6v12"/></svg>
        </button>
        <button class="fs-play-btn" onclick={togglePlay} title={$isPlaying ? 'Pause' : 'Play'}>
          {#if $isPlaying}
            <svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor"><rect x="6" y="5" width="4.5" height="14" rx="1.5"/><rect x="13.5" y="5" width="4.5" height="14" rx="1.5"/></svg>
          {:else}
            <svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M8 5.5v13L19 12z"/></svg>
          {/if}
        </button>
        <button class="fs-btn" onclick={playNext} title="Next">
          <svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 6.5v11L14 12z"/><path d="M18 6v12"/></svg>
        </button>
        <button class="fs-mode-btn" class:active={$loop !== 'none'} aria-pressed={$loop !== 'none'} onclick={cycleLoop} title={$loop === 'one' ? 'Repeat one' : $loop === 'all' ? 'Repeat all' : 'No repeat'}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>{#if $loop === 'one'}<path d="M11 10h1v4"/>{/if}</svg>
        </button>
      </div>

      <!-- Volume -->
      <div class="fs-volume">
        <button class="fs-vol-icon fs-mute" onclick={toggleMute} title={$volume > 0 ? 'Mute' : 'Unmute'} aria-pressed={$volume === 0}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4z"/>{#if $volume === 0}<path d="m23 9-6 6"/><path d="m17 9 6 6"/>{:else}<path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>{/if}</svg>
        </button>
        <div
          class="fs-vol-bar"
          use:dragBar={{
            onDrag: (p) => setVolume(p),
            onCommit: (p) => setVolume(p)
          }}
        >
          <div class="fs-vol-fill" style="width: {$volume * 100}%"></div>
        </div>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="fs-vol-icon"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
      </div>

      {#if $autoDJActive}
        <AutoDJPanel />
      {/if}

    </div>

    <!-- Queue panel (hidden on mobile when playing tab active; always hidden in art-mode) -->
    <div class="fs-queue-panel" class:mobile-hidden={tab === 'playing'}>
      <QueuePanel />
    </div>

  </div>
  {/if}

  {#if $autoDJToast}
    <div class="autodj-toast">{$autoDJToast}</div>
  {/if}

</div>

<style>
  .fs-overlay {
    position: fixed;
    inset: 0;
    z-index: 500;
    background: var(--bg-secondary);
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  /* ── Art-mode: fullscreen background ── */
  .fs-overlay.art-mode {
    overflow: hidden;
    background: var(--black);
  }

  .fs-art-bg-wrap {
    position: absolute;
    inset: 0;
    z-index: 0;
    cursor: zoom-out;
    overflow: hidden;
  }

  .fs-art-bg {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center;
    display: block;
  }

  /* Pan (Ken Burns) mode */
  .fs-art-bg.vis-pan {
    object-fit: unset;
    position: absolute;
  }

  .fs-art-bg.vis-pan-h {
    height: 100%;
    width: auto;
    min-width: unset;
    top: 0;
    left: 0;
    animation: pan-h 25s ease-in-out infinite alternate;
  }

  .fs-art-bg.vis-pan-v {
    width: 100%;
    height: auto;
    min-height: unset;
    top: 0;
    left: 0;
    animation: pan-v 25s ease-in-out infinite alternate;
  }

  @keyframes pan-h {
    from { transform: translateX(0); }
    to   { transform: translateX(calc(-100% + 100vw)); }
  }

  @keyframes pan-v {
    from { transform: translateY(0); }
    to   { transform: translateY(calc(-100% + 100vh)); }
  }

  /* Hide image when canvas visualizer is active */
  .fs-art-bg.vis-hidden {
    display: none;
  }

  /* Milkdrop canvas */
  .fs-vis-canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    display: block;
  }

  .vis-picker {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .vis-segment {
    display: inline-flex;
    gap: 2px;
    padding: 3px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--white) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--white) 12%, transparent);
    backdrop-filter: blur(16px);
    -webkit-backdrop-filter: blur(16px);
  }

  .vis-mode-btn {
    padding: 5px 14px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    color: color-mix(in srgb, var(--white) 60%, transparent);
    transition: background 0.25s var(--ease), color 0.25s var(--ease);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
  }

  .vis-mode-btn:hover {
    color: var(--white);
  }

  .vis-mode-btn.active {
    color: var(--white);
    background: color-mix(in srgb, var(--white) 22%, transparent);
  }

  /* Raise header and body above the art background */
  .art-mode .fs-header,
  .art-mode .fs-body {
    position: relative;
    z-index: 1;
  }

  /* Auto-hide controls in art-mode */
  .art-mode .fs-header,
  .art-mode .fs-player-panel {
    transition: opacity 0.5s ease;
  }

  .art-mode.ui-hidden .fs-header,
  .art-mode.ui-hidden .fs-player-panel {
    opacity: 0;
    pointer-events: none;
  }

  /* Header in art-mode: transparent, white text */
  .art-mode .fs-header {
    background: transparent;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }

  .art-mode .fs-close,
  .art-mode .fs-collapse-art {
    color: var(--white);
    filter: drop-shadow(0 1px 2px color-mix(in srgb, var(--black) 70%, transparent))
            drop-shadow(0 0 6px color-mix(in srgb, var(--black) 50%, transparent));
  }

  /* Body in art-mode: fill remaining space, push controls to bottom */
  .art-mode .fs-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
  }

  /* Art square hidden in art-mode */
  .art-mode .fs-art-wrap {
    display: none;
  }

  /* Queue hidden in art-mode */
  .art-mode .fs-queue-panel {
    display: none !important;
  }

  /* Player panel fills full width, anchors to bottom, gradient overlay */
  .art-mode .fs-player-panel {
    flex: 1 !important;
    width: 100% !important;
    max-width: none !important;
    justify-content: flex-end !important;
    padding: 0 48px 48px !important;
    background: linear-gradient(to top, color-mix(in srgb, var(--black) 88%, transparent) 0%, color-mix(in srgb, var(--black) 60%, transparent) 50%, transparent 100%);
  }

  /* Override art-mode colors for all text/controls */
  .art-mode .fs-title { color: var(--white); }
  .art-mode .fs-artist { color: color-mix(in srgb, var(--white) 70%, transparent); }
  .art-mode .fs-times { color: color-mix(in srgb, var(--white) 50%, transparent); }
  .art-mode .fs-progress-bar { background: color-mix(in srgb, var(--white) 20%, transparent); }
  .art-mode .fs-progress-fill { background: color-mix(in srgb, var(--white) 90%, transparent); }
  .art-mode .fs-progress-thumb { background: var(--white); }
  .art-mode .fs-btn { color: var(--white); }
  .art-mode .fs-play-btn { background: color-mix(in srgb, var(--white) 95%, transparent); color: var(--black); }
  .art-mode .fs-mode-btn { color: color-mix(in srgb, var(--white) 45%, transparent); }
  .art-mode .fs-mode-btn.active { color: var(--accent); }
  .art-mode .fs-vol-icon { color: color-mix(in srgb, var(--white) 45%, transparent); }
  .art-mode .fs-vol-bar { background: color-mix(in srgb, var(--white) 20%, transparent); }
  .art-mode .fs-vol-fill { background: color-mix(in srgb, var(--white) 65%, transparent); }
  .art-mode .fs-volume { display: flex !important; }

  /* ── Normal mode styles ── */

  .fs-overlay {
    --ease: cubic-bezier(0.22, 1, 0.36, 1);
  }

  .fs-overlay :global(button:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
    border-radius: 6px;
  }

  .fs-ambient {
    position: fixed;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
  }

  .fs-ambient::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(to bottom, transparent 0%, var(--bg-secondary) 100%);
  }

  .fs-ambient img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    transform: scale(1.4);
    filter: blur(70px) saturate(1.5);
    opacity: 0.5;
  }

  .fs-header,
  .fs-body {
    position: relative;
    z-index: 1;
  }

  .fs-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 20px 8px;
    flex-shrink: 0;
    position: sticky;
    top: 0;
    z-index: 2;
    backdrop-filter: blur(16px);
    -webkit-backdrop-filter: blur(16px);
  }

  .fs-tabs {
    display: flex;
    background: color-mix(in srgb, var(--bg-elevated) 60%, transparent);
    backdrop-filter: blur(16px);
    -webkit-backdrop-filter: blur(16px);
    border-radius: 10px;
    padding: 3px;
    gap: 2px;
  }

  .fs-tab {
    padding: 7px 20px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-secondary);
    display: flex;
    align-items: center;
    gap: 6px;
    transition: background 0.25s var(--ease), color 0.25s var(--ease), box-shadow 0.25s var(--ease);
  }

  .fs-tab.active {
    background: var(--bg-primary);
    color: var(--text-primary);
    box-shadow: 0 1px 4px color-mix(in srgb, var(--black) 30%, transparent);
  }

  .fs-tab-count {
    font-size: 11px;
    font-weight: 700;
    background: var(--accent);
    color: var(--on-accent);
    border-radius: 10px;
    padding: 1px 6px;
    line-height: 1.4;
  }

  .fs-close {
    color: var(--text-secondary);
    display: flex;
    padding: 4px;
    transition: color 0.25s var(--ease);
  }

  .fs-close:hover {
    color: var(--text-primary);
  }

  .fs-header-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .autodj-badge {
    padding: 3px 10px;
    border-radius: 12px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .fs-collapse-art {
    color: var(--text-secondary);
    display: flex;
    padding: 4px;
    transition: color 0.25s var(--ease);
  }

  .fs-collapse-art:hover {
    color: var(--text-primary);
  }

  .fs-body {
    flex: 1;
    display: flex;
    flex-direction: row;
    min-height: 0;
  }

  .fs-player-panel {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 24px;
    padding: 0 40px 40px;
    width: 100%;
  }

  .fs-queue-panel {
    overflow-y: auto;
    width: 100%;
  }

  .mobile-hidden {
    display: none;
  }

  .fs-art-wrap {
    width: 100%;
    max-width: min(440px, 46vh);
  }

  .fs-art-wrap.has-art {
    cursor: zoom-in;
  }

  .fs-art {
    width: 100%;
    aspect-ratio: 1;
    border-radius: 14px;
    object-fit: cover;
    display: block;
    box-shadow:
      0 0 0 1px color-mix(in srgb, var(--white) 6%, transparent),
      0 2px 6px color-mix(in srgb, var(--black) 30%, transparent),
      0 24px 64px color-mix(in srgb, var(--black) 45%, transparent);
    transform: scale(0.94);
    transition: transform 0.6s var(--ease), box-shadow 0.6s var(--ease);
  }

  .fs-art-wrap.playing .fs-art {
    transform: scale(1);
  }

  .fs-art-wrap.has-art.playing:hover .fs-art {
    transform: scale(1.015);
  }

  .fs-art.placeholder {
    background: linear-gradient(135deg, var(--bg-elevated), var(--bg-highlight));
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .fs-info {
    text-align: left;
    width: 100%;
  }

  .fs-title {
    font-size: 26px;
    font-weight: 600;
    letter-spacing: -0.01em;
    line-height: 1.2;
    margin-bottom: 4px;
    white-space: nowrap;
    overflow: hidden;
  }

  .fs-title.overflowing {
    mask-image: linear-gradient(to right, var(--black) calc(100% - 28px), transparent);
    -webkit-mask-image: linear-gradient(to right, var(--black) calc(100% - 28px), transparent);
  }

  .fs-title span {
    display: inline-block;
  }

  .fs-title span.scrolling {
    animation: title-scroll var(--dur) ease-in-out infinite alternate;
  }

  @keyframes title-scroll {
    0%, 15% { transform: translateX(0); }
    85%, 100% { transform: translateX(var(--shift)); }
  }

  .fs-artist {
    font-size: 16px;
    color: var(--text-secondary);
  }

  .fs-ownership {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 10px;
    font-size: 13px;
    color: var(--text-secondary);
  }

  .fs-ownership strong {
    color: var(--text-primary);
    font-weight: 600;
  }

  .fs-play-here-btn {
    font-size: 12px;
    font-weight: 700;
    color: var(--accent);
    padding: 4px 12px;
    border: 1px solid var(--accent);
    border-radius: 20px;
    transition: background 0.25s var(--ease);
  }

  .fs-play-here-btn:hover {
    background: color-mix(in srgb, var(--accent) 20%, transparent);
  }

  .fs-artist--link {
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    transition: color 0.25s var(--ease);
  }

  .fs-artist--link:hover {
    color: var(--text-primary);
    text-decoration: underline;
  }

  .fs-progress-section {
    width: 100%;
  }

  .fs-progress-bar {
    width: 100%;
    height: 4px;
    background: color-mix(in srgb, var(--text-primary) 15%, transparent);
    border-radius: 2px;
    cursor: pointer;
    position: relative;
    margin-bottom: 8px;
    transition: height 0.25s var(--ease), margin 0.25s var(--ease);
  }

  .fs-progress-bar::after {
    content: '';
    position: absolute;
    inset: -10px 0;
  }

  .fs-progress-bar:hover {
    height: 6px;
    margin: -1px 0 7px;
  }

  .fs-progress-fill {
    height: 100%;
    background: var(--text-primary);
    border-radius: 2px;
    position: relative;
  }

  .fs-progress-thumb {
    position: absolute;
    right: -6px;
    top: 50%;
    transform: translateY(-50%);
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--text-primary);
    opacity: 0;
    transition: opacity 0.25s var(--ease);
  }

  .fs-progress-bar:hover .fs-progress-thumb,
  .fs-progress-fill.seeking .fs-progress-thumb {
    opacity: 1;
  }

  .fs-times {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--text-subdued);
  }

  .fs-controls {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 24px;
    width: 100%;
  }

  .fs-btn {
    color: var(--text-primary);
    display: flex;
    transition: transform 0.25s var(--ease), opacity 0.25s var(--ease);
  }

  .fs-btn:hover {
    opacity: 0.75;
  }

  .fs-btn:active {
    transform: scale(0.92);
  }

  .fs-play-btn {
    width: 68px;
    height: 68px;
    border-radius: 50%;
    background: var(--text-primary);
    color: var(--bg-primary);
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 6px 24px color-mix(in srgb, var(--text-primary) 22%, transparent);
    transition: transform 0.25s var(--ease), box-shadow 0.25s var(--ease);
    flex-shrink: 0;
  }

  .fs-play-btn:hover {
    transform: scale(1.04);
  }

  .fs-play-btn:active {
    transform: scale(0.95);
  }

  .fs-mode-btn {
    position: relative;
    color: var(--text-subdued);
    display: flex;
    padding: 8px;
    transition: color 0.25s var(--ease), transform 0.25s var(--ease);
  }

  .fs-mode-btn:hover {
    color: var(--text-primary);
  }

  .fs-mode-btn:active {
    transform: scale(0.92);
  }

  .fs-mode-btn.active {
    color: var(--accent);
  }

  .fs-mode-btn::after {
    content: '';
    position: absolute;
    bottom: 0;
    left: 50%;
    width: 4px;
    height: 4px;
    margin-left: -2px;
    border-radius: 50%;
    background: currentColor;
    opacity: 0;
    transform: scale(0);
    transition: opacity 0.25s var(--ease), transform 0.25s var(--ease);
  }

  .fs-mode-btn.active::after {
    opacity: 1;
    transform: scale(1);
  }

  .fs-volume {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
  }

  .fs-vol-icon {
    color: var(--text-subdued);
    flex-shrink: 0;
  }

  .fs-mute {
    display: flex;
    padding: 0;
    transition: color 0.25s var(--ease);
  }

  .fs-mute:hover {
    color: var(--text-primary);
  }

  .fs-vol-bar {
    flex: 1;
    height: 4px;
    background: color-mix(in srgb, var(--text-primary) 15%, transparent);
    border-radius: 2px;
    cursor: pointer;
    position: relative;
  }

  .fs-vol-bar::after {
    content: '';
    position: absolute;
    inset: -10px 0;
  }

  .fs-vol-fill {
    height: 100%;
    background: var(--text-secondary);
    border-radius: 2px;
  }

  /* Desktop: side-by-side layout, tabs hidden */
  @media (min-width: 900px) {
    .fs-tabs {
      display: none;
    }

    .fs-header {
      justify-content: flex-start;
      gap: 0;
    }

    /* In art-mode on desktop, header stays space-between for the collapse button */
    .art-mode .fs-header {
      justify-content: space-between;
    }

    .fs-body {
      overflow: hidden;
    }

    .fs-player-panel {
      flex: 0 0 480px;
      justify-content: center;
      padding: 0 48px 48px;
    }

    .fs-player-panel.mobile-hidden,
    .fs-queue-panel.mobile-hidden {
      display: flex;
    }

    .fs-queue-panel {
      flex: 1;
      display: flex;
      flex-direction: column;
      border-left: 1px solid var(--bg-elevated);
      padding: 16px 0 0;
    }
  }

  /* Mobile: tab-controlled single panel, volume hidden */
  @media (max-width: 899px) {
    .fs-body {
      flex-direction: column;
    }

    .fs-player-panel {
      padding: 0 24px 32px;
      gap: 20px;
    }

    .fs-volume {
      display: none;
    }

    .art-mode .fs-player-panel {
      padding: 0 24px 40px !important;
    }
  }

  .autodj-toast {
    position: absolute;
    bottom: 80px;
    left: 50%;
    transform: translateX(-50%);
    background: color-mix(in srgb, var(--danger) 92%, transparent);
    color: var(--on-danger);
    padding: 8px 16px;
    border-radius: 6px;
    font-size: 13px;
    z-index: 10;
    pointer-events: none;
    white-space: nowrap;
  }

  @media (prefers-reduced-motion: reduce) {
    .fs-overlay :global(*),
    .fs-overlay :global(*::after) {
      transition-duration: 0.01ms !important;
      animation: none !important;
    }
  }

  /* ── Title Card ── */

  .title-card {
    position: absolute;
    top: 40%;
    left: 50%;
    text-align: center;
    pointer-events: none;
    z-index: 3;
    animation: tc-in 0.4s cubic-bezier(0.22, 1, 0.36, 1) forwards;
  }
  @keyframes tc-in {
    from { opacity: 0; transform: translate(-50%, -40%); }
    to   { opacity: 1; transform: translate(-50%, -50%); }
  }

  .tc-artist {
    font-size: clamp(18px, 4vw, 36px);
    font-weight: 500;
    color: color-mix(in srgb, var(--white) 70%, transparent);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    margin-bottom: 8px;
    text-shadow: 0 2px 16px color-mix(in srgb, var(--black) 60%, transparent);
  }
  .tc-title {
    font-size: clamp(28px, 7vw, 72px);
    font-weight: 800;
    color: var(--white);
    line-height: 1.05;
    text-shadow: 0 4px 24px color-mix(in srgb, var(--black) 70%, transparent);
    word-break: break-word;
  }

</style>
