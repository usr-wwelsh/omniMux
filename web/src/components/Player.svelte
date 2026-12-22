<script lang="ts">
  import { get } from 'svelte/store';
  import { currentTrack, isPlaying, currentTime, duration, volume, shuffle, loop, togglePlay, seek, setVolume, playNext, playPrev, toggleShuffle, cycleLoop, formatTime, activeDeviceId, localDeviceId, claimPlayback } from '#lib/stores/player';
  import { otherDevices } from '#lib/stores/devices';
  import { showFullscreenPlayer } from '#lib/stores/ui';
  import { dragBar } from '#lib/dragBar';
  import DevicesPopover from './DevicesPopover.svelte';

  let seeking = $state(false);
  let seekPct = $state(0);
  let showDevices = $state(false);

  const isActivePlayer = $derived(!$activeDeviceId || $activeDeviceId === $localDeviceId);
  const activeDeviceName = $derived(
    $otherDevices.find((d) => d.device_id === $activeDeviceId)?.device_name ?? 'another device'
  );

  let progress = $derived(
    seeking ? seekPct * 100 : $duration > 0 ? ($currentTime / $duration) * 100 : 0
  );

  let mutedVolume = $state(0);

  function toggleMute() {
    const v = get(volume);
    if (v > 0) { mutedVolume = v; setVolume(0); }
    else setVolume(mutedVolume || 1);
  }
</script>

{#if $currentTrack}
{#if !isActivePlayer}
<div class="ownership-bar">
  <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M4 6h18V4H4c-1.1 0-2 .9-2 2v11H0v3h14v-3H4V6zm19 2h-6c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h6c.55 0 1-.45 1-1V9c0-.55-.45-1-1-1zm-1 9h-4v-7h4v7z"/></svg>
  <span>Playing on <strong>{activeDeviceName}</strong></span>
  <button class="play-here-btn" onclick={claimPlayback}>Play here</button>
</div>
{/if}
<div class="player" class:inactive={!isActivePlayer}>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="player-track" onclick={() => showFullscreenPlayer.set(true)}>
    {#if $currentTrack.coverUrl}
      <img src={$currentTrack.coverUrl} alt="" class="player-cover" />
    {:else}
      <div class="player-cover placeholder"></div>
    {/if}
    <div class="player-info">
      <div class="player-title">{$currentTrack.title}</div>
      <div class="player-artist">{$currentTrack.artist}</div>
    </div>
  </div>

  <div class="player-controls">
    <div class="player-buttons">
      <button class="control-btn mode-btn" class:active={$shuffle} onclick={toggleShuffle} title="Shuffle">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M10.59 9.17L5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41l-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z"/></svg>
      </button>
      <button class="control-btn" onclick={playPrev} title="Previous">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/></svg>
      </button>
      <button class="control-btn play-btn" onclick={togglePlay} title={$isPlaying ? 'Pause' : 'Play'}>
        {#if $isPlaying}
          <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
        {:else}
          <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
        {/if}
      </button>
      <button class="control-btn" onclick={playNext} title="Next">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg>
      </button>
      <button class="control-btn mode-btn" class:active={$loop !== 'none'} onclick={cycleLoop} title={$loop === 'one' ? 'Repeat one' : $loop === 'all' ? 'Repeat all' : 'No repeat'}>
        {#if $loop === 'one'}
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4zm-4-2V9h-1l-2 1v1h1.5v4H13z"/></svg>
        {:else}
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z"/></svg>
        {/if}
      </button>
    </div>
    <div class="player-progress-row">
      <span class="time">{formatTime(seeking ? seekPct * $duration : $currentTime)}</span>
      <div
        class="progress-bar"
        use:dragBar={{
          onDrag: (p) => { seeking = true; seekPct = p; },
          onCommit: (p) => { seeking = false; seek(p * $duration); },
          onCancel: () => { seeking = false; }
        }}
      >
        <div class="progress-fill" class:no-transition={seeking} style="width: {progress}%"></div>
      </div>
      <span class="time">{formatTime($duration)}</span>
    </div>
  </div>

  <div class="player-volume">
    <div class="devices-wrap">
      <button class="control-btn devices-btn" class:active={$otherDevices.length > 0} onclick={() => showDevices = !showDevices} title="Devices">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M4 6h18V4H4c-1.1 0-2 .9-2 2v11H0v3h14v-3H4V6zm19 2h-6c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h6c.55 0 1-.45 1-1V9c0-.55-.45-1-1-1zm-1 9h-4v-7h4v7z"/></svg>
        {#if $otherDevices.length > 0}
          <span class="device-badge">{$otherDevices.length}</span>
        {/if}
      </button>
      {#if showDevices}
        <DevicesPopover onclose={() => showDevices = false} />
      {/if}
    </div>
    <button class="control-btn mute-btn" onclick={toggleMute} title={$volume > 0 ? 'Mute' : 'Unmute'} aria-label={$volume > 0 ? 'Mute' : 'Unmute'}>
      {#if $volume > 0}
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/></svg>
      {:else}
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>
      {/if}
    </button>
    <div
      class="volume-bar"
      use:dragBar={{
        onDrag: (p) => setVolume(p),
        onCommit: (p) => setVolume(p)
      }}
    >
      <div class="volume-fill no-transition" style="width: {$volume * 100}%"></div>
    </div>
  </div>
</div>
{/if}

<style>
  .ownership-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 16px;
    background: color-mix(in srgb, var(--accent) 12%, var(--bg-secondary));
    border-top: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
    font-size: 12px;
    color: var(--text-secondary);
  }

  .ownership-bar strong {
    color: var(--text-primary);
    font-weight: 600;
  }

  .play-here-btn {
    margin-left: auto;
    font-size: 11px;
    font-weight: 700;
    color: var(--accent);
    padding: 3px 10px;
    border: 1px solid var(--accent);
    border-radius: 20px;
    transition: background 0.15s;
    white-space: nowrap;
  }

  .play-here-btn:hover {
    background: color-mix(in srgb, var(--accent) 20%, transparent);
  }

  .player {
    display: flex;
    align-items: center;
    height: var(--player-height);
    background: var(--bg-secondary);
    border-top: 1px solid var(--border);
    padding: 0 16px;
    gap: 16px;
  }

  .player.inactive .player-controls {
    opacity: 0.45;
    pointer-events: none;
  }

  .player-track {
    display: flex;
    align-items: center;
    gap: 12px;
    flex: 1;
    min-width: 0;
    cursor: pointer;
  }

  .player-track:hover .player-title {
    color: var(--accent);
  }

  .player-cover {
    width: 48px;
    height: 48px;
    border-radius: 4px;
    object-fit: cover;
    flex-shrink: 0;
  }

  .player-cover.placeholder {
    background: var(--bg-elevated);
  }

  .player-info {
    min-width: 0;
  }

  .player-title {
    font-size: 14px;
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .player-artist {
    font-size: 12px;
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .player-controls {
    flex: 2;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
  }

  .player-buttons {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .control-btn {
    color: var(--text-secondary);
    display: flex;
    align-items: center;
    justify-content: center;
    transition: color 0.15s;
  }

  .control-btn:hover {
    color: var(--text-primary);
  }

  .mode-btn.active {
    color: var(--accent);
  }

  .play-btn {
    background: var(--text-primary);
    color: var(--bg-primary) !important;
    border-radius: 50%;
    width: 36px;
    height: 36px;
  }

  .player-progress-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    max-width: 600px;
  }

  .time {
    font-size: 11px;
    color: var(--text-secondary);
    min-width: 35px;
    text-align: center;
  }

  .progress-bar, .volume-bar {
    flex: 1;
    height: 4px;
    background: var(--bg-highlight);
    border-radius: 2px;
    cursor: pointer;
    position: relative;
  }

  .progress-fill, .volume-fill {
    height: 100%;
    background: var(--accent);
    border-radius: 2px;
    transition: width 0.1s linear;
  }

  .no-transition {
    transition: none;
  }

  .progress-bar:hover .progress-fill,
  .volume-bar:hover .volume-fill {
    background: var(--accent-hover);
  }

  .player-volume {
    flex: 0.5;
    display: flex;
    align-items: center;
    gap: 8px;
    justify-content: flex-end;
  }

  .mute-btn {
    flex-shrink: 0;
  }

  .devices-wrap {
    position: relative;
  }

  .devices-btn {
    position: relative;
  }

  .devices-btn.active {
    color: var(--accent);
  }

  .device-badge {
    position: absolute;
    top: -4px;
    right: -4px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 9px;
    font-weight: 700;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  @media (max-width: 768px) {
    .player-controls {
      display: none;
    }
    .player-volume {
      display: none;
    }
    .player {
      padding: 0 12px;
    }
    .player-track {
      flex: 1;
    }
  }
</style>
