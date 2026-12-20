<script lang="ts">
  import '../app.css';
  import { auth, isGuest } from '#lib/auth';
  import { goto, beforeNavigate, afterNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import { scrollKey, rememberScroll, recallScroll, restoreScroll } from '#lib/scrollMemory';
  import Sidebar from '../components/Sidebar.svelte';
  import BottomNav from '../components/BottomNav.svelte';
  import Player from '../components/Player.svelte';
  import MiniPlayer from '../components/MiniPlayer.svelte';
  import NowPlaying from '../components/NowPlaying.svelte';
  import GuestBanner from '../components/GuestBanner.svelte';
  import UpdateBanner from '../components/UpdateBanner.svelte';
  import { startDeviceSync, stopDeviceSync } from '#lib/stores/devices';
  import { loadCoverOverrides } from '#lib/covers';
  import { initSettingsSync, resetSettingsSync } from '#lib/stores/settingsSync';
  import { showFullscreenPlayer } from '#lib/stores/ui';
  import { theme } from '#lib/stores/theme';
  import { get } from 'svelte/store';
  import { togglePlay, seek, setVolume, playNext, playPrev, toggleShuffle, cycleLoop, currentTime, duration, volume, currentTrack } from '#lib/stores/player';

  $effect(() => {
    document.documentElement.setAttribute('data-theme', $theme);
  });

  $effect(() => {
    document.title = $currentTrack
      ? `${$currentTrack.title} · ${$currentTrack.artist} — omniMux`
      : 'omniMux';
  });
  import FullscreenPlayer from '../components/FullscreenPlayer.svelte';
  import AddToPlaylistModal from '../components/AddToPlaylistModal.svelte';
  import PlaylistPickerModal from '../components/PlaylistPickerModal.svelte';

  let { children } = $props();

  let isMobile = $state(false);

  // The page scrolls inside .content-scroll rather than the window, so SvelteKit's
  // scroll handling never applies: back/forward has to be restored by hand, and a
  // fresh navigation has to be reset to the top.
  let scroller = $state<HTMLElement | null>(null);

  beforeNavigate((nav) => {
    if (scroller && nav.from) rememberScroll(scrollKey(nav.from.url), scroller.scrollTop);
  });

  // Any page we have been to is restored, not just history navigations: the nav
  // tabs are links, and tapping "Library" is how most people go back to it.
  afterNavigate((nav) => {
    if (!scroller || !nav.to) return;
    restoreScroll(scroller, recallScroll(scrollKey(nav.to.url)) ?? 0);
  });

  $effect(() => {
    if (typeof window !== 'undefined') {
      const check = () => (isMobile = window.innerWidth < 768);
      check();
      window.addEventListener('resize', check);
      return () => window.removeEventListener('resize', check);
    }
  });

  let startedOffline = false;
  $effect(() => {
    if (startedOffline) return;
    startedOffline = true;
    if ($auth.authenticated && !navigator.onLine && page.url.pathname === '/') goto('/offline');
  });

  $effect(() => {
    if (!$auth.authenticated && page.url.pathname !== '/login') {
      goto('/login');
    }
  });

  $effect(() => {
    if ($auth.authenticated) {
      startDeviceSync();
      initSettingsSync();
      loadCoverOverrides();
      return () => {
        stopDeviceSync();
        resetSettingsSync();
      };
    }
  });

  let isLogin = $derived(page.url.pathname === '/login');

  let mutedVolume = $state(0);

  $effect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      const editable = (e.target as HTMLElement)?.isContentEditable;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || editable) return;

      switch (e.key) {
        case ' ':
          e.preventDefault();
          togglePlay();
          break;
        case 'ArrowRight':
          e.preventDefault();
          if (e.shiftKey) playNext();
          else seek(Math.min(get(currentTime) + 10, get(duration)));
          break;
        case 'ArrowLeft':
          e.preventDefault();
          if (e.shiftKey) playPrev();
          else seek(Math.max(get(currentTime) - 10, 0));
          break;
        case 'ArrowUp':
          e.preventDefault();
          setVolume(Math.min(get(volume) + 0.05, 1));
          break;
        case 'ArrowDown':
          e.preventDefault();
          setVolume(Math.max(get(volume) - 0.05, 0));
          break;
        case 'm':
        case 'M': {
          const v = get(volume);
          if (v > 0) { mutedVolume = v; setVolume(0); }
          else setVolume(mutedVolume || 1);
          break;
        }
        case 's':
        case 'S':
          toggleShuffle();
          break;
        case 'r':
        case 'R':
          cycleLoop();
          break;
        case 'f':
        case 'F':
          showFullscreenPlayer.update(v => !v);
          break;
      }
    }

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });
</script>

{#if isLogin}
  {@render children()}
{:else if $auth.authenticated}
  <div class="app-shell" class:mobile={isMobile} class:has-player={!isMobile && !!$currentTrack}>
    {#if !isMobile}
      <Sidebar />
    {/if}

    <main class="main-content">
      <div class="content-scroll" bind:this={scroller}>
        {#if $isGuest}
          <GuestBanner />
        {:else}
          <UpdateBanner />
        {/if}
        {@render children()}
      </div>
    </main>

    {#if !isMobile}
      <NowPlaying />
    {/if}
  </div>

  {#if isMobile}
    <MiniPlayer />
    <BottomNav />
  {:else}
    <Player />
  {/if}

  {#if $showFullscreenPlayer}
    <FullscreenPlayer />
  {/if}

  {#if !$isGuest}
    <AddToPlaylistModal />
  {/if}

  <PlaylistPickerModal />
{/if}

<style>
  .app-shell {
    animation: shell-in 450ms ease-out backwards;
    display: flex;
    height: 100vh;
    overflow: hidden;
  }

  @keyframes shell-in {
    from {
      opacity: 0;
      transform: scale(0.99);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .app-shell {
      animation: none;
    }
  }

  .app-shell.has-player {
    height: calc(100vh - var(--player-height));
  }

  .app-shell.mobile {
    height: 100vh;
    height: 100dvh;
    overflow: hidden;
    flex-direction: column;
  }

  .main-content {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .content-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    touch-action: pan-y;
    padding: 24px;
    padding-bottom: calc(24px + var(--bottom-nav-height) + var(--mini-player-height));
  }

  @media (max-width: 768px) {
    .content-scroll {
      padding: 16px;
      padding-bottom: calc(16px + var(--bottom-nav-height) + var(--mini-player-height));
    }
  }
</style>
