import { writable, get } from 'svelte/store';
import { hasCoverOverride } from '../covers';
import { streamUrl, coverArtUrl, fetchItunesArtwork, subsonic, type Song } from '../subsonic';
import { auth } from '../auth';
import { offlineMedia } from '../offlineStore';
import { api } from '../api';
import {
  backoffDelay, advancedPast, STALL_PROGRESS_SECONDS, HEALTHY_PLAYBACK_SECONDS,
  RECOVERY_TIMEOUT_MS,
} from '../playbackRecovery';
import { rateFor } from './autodjEngine';
import { loadSession, saveSession, resumePlan, type ResumePlan } from '../playbackSession';

export interface DJMeta {
  bpm: number;      // score contribution 0–3
  energy: number;   // score contribution 0–2
  harmonic: boolean;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  album: string;
  albumId: string;
  coverArt?: string;
  duration: number;
  streamUrl?: string;
  coverUrl?: string;
  hqCoverUrl?: string;
  bpm?: number;
  djMeta?: DJMeta;
}

export const currentTrack = writable<Track | null>(null);
export const queue = writable<Track[]>([]);
export const queueIndex = writable<number>(-1);
export const isPlaying = writable(false);
export const currentTime = writable(0);
export const duration = writable(0);

const _storedVolume = typeof localStorage !== 'undefined'
  ? parseFloat(localStorage.getItem('omnimux-volume') ?? '')
  : NaN;
export const volume = writable(
  Number.isFinite(_storedVolume) ? Math.min(Math.max(_storedVolume, 0), 1) : 1
);
volume.subscribe((v) => {
  if (typeof localStorage !== 'undefined') localStorage.setItem('omnimux-volume', String(v));
});

export const tempoTarget = writable<number | null>(null);

export const keylock = writable(
  typeof localStorage !== 'undefined' && localStorage.getItem('omnimux-keylock') === 'true'
);
keylock.subscribe((v) => {
  if (typeof localStorage !== 'undefined') localStorage.setItem('omnimux-keylock', String(v));
});

export const shuffle = writable(
  typeof localStorage !== 'undefined' && localStorage.getItem('omnimux-shuffle') === '1'
);
shuffle.subscribe((s) => {
  if (typeof localStorage !== 'undefined') localStorage.setItem('omnimux-shuffle', s ? '1' : '0');
});

const _storedLoop = typeof localStorage !== 'undefined' ? localStorage.getItem('omnimux-loop') : null;
export const loop = writable<'none' | 'all' | 'one'>(
  _storedLoop === 'all' || _storedLoop === 'one' ? _storedLoop : 'none'
);
loop.subscribe((l) => {
  if (typeof localStorage !== 'undefined') localStorage.setItem('omnimux-loop', l);
});

// Which device is currently playing audio (server-synced)
export const activeDeviceId = writable<string | null>(null);
// This device's own ID (set by devices.ts on startup)
export const localDeviceId = writable<string>('');
// When true, this device ignores server queue sync entirely
export const soloMode = writable<boolean>(
  typeof localStorage !== 'undefined' && localStorage.getItem('omnimux-solo') === '1'
);
soloMode.subscribe((v) => {
  if (typeof localStorage !== 'undefined') localStorage.setItem('omnimux-solo', v ? '1' : '0');
});

let audio: HTMLAudioElement | null = null;
let crossfadeAudio: HTMLAudioElement | null = null;
let _isCrossfading = false;
let _crossfadeTimerId: ReturnType<typeof setTimeout> | null = null;
let _crossfadeChecker: ((ct: number, dur: number) => void) | null = null;

export function registerCrossfadeChecker(fn: ((ct: number, dur: number) => void) | null) {
  _crossfadeChecker = fn;
}

// Call this inside a user-gesture handler to unlock crossfadeAudio for autoplay.
// Without this, Safari (and strict-autoplay Chrome) may silently reject the first cf.play().
export function warmUpCrossfadeAudio() {
  if (typeof window === 'undefined') return;
  if (!crossfadeAudio) crossfadeAudio = new Audio();
  crossfadeAudio.play().catch(() => {});
  crossfadeAudio.pause();
}

// True when the user/queue intends audio to be playing here. Distinct from the
// `isPlaying` store, which flips false on transient stalls (e.g. a network drop).
// Used to decide whether to auto-recover playback once connectivity returns.
let _playIntent = false;
let _recovering = false;
let _recoverTimer: ReturnType<typeof setTimeout> | null = null;
// Consecutive reloads that didn't produce sustained playback — drives the backoff so a
// tab that stalls every second doesn't reload itself into one-second bursts of audio.
let _recoverAttempts = 0;
// Playback position when trouble was first noticed, used both to tell a stall that
// resolved itself from one that didn't, and to judge whether a reload actually stuck.
let _recoverFromPosition = 0;

let _pushTimer: ReturnType<typeof setTimeout> | null = null;
let _crossfadeSafetyTimer: ReturnType<typeof setTimeout> | null = null;
let _artworkFetchToken = 0; // incremented on each track change to cancel stale artwork fetches
// Tracks the seek_issued_at of the last remote seek we applied, to avoid re-applying
let _lastAppliedSeekIssuedAt = 0;
// Suppress server index changes for this window after a crossfade completes
let _crossfadeBlackoutUntil = 0;
const CROSSFADE_BLACKOUT_MS = 2000;
// Last confirmed server queue version — used for optimistic locking
let _knownQueueVersion = 0;
// True from the moment a local change schedules a push until the push completes.
// While set, server poll state is behind what the user sees here and must not
// be applied — otherwise a poll landing inside the debounce window reverts the
// change (e.g. replays the previous track right after clicking a new one).
let _pushPending = false;
// Suppress poll-driven queue overwrites while a batch fill is in progress
export const suppressQueuePollApply = writable(false);

// Relaunching the installed app from the homescreen navigates to start_url, which
// reloads the page and wipes every store. The server still has the queue, but not
// where in the track we were — that comes from the snapshot written while playing.
const _lastSession = loadSession();
// Cleared by the first server queue state we apply: only that first one is a
// restore, everything after it is a live change from this or another device.
let _coldStart = true;
let _lastSessionSave = 0;
const SESSION_SAVE_INTERVAL_MS = 2000;

function persistSession(force = false) {
  const track = get(currentTrack);
  if (!track || !audio || !isThisDeviceActive()) return;
  const now = Date.now();
  if (!force && now - _lastSessionSave < SESSION_SAVE_INTERVAL_MS) return;
  _lastSessionSave = now;
  saveSession({
    trackId: track.id,
    index: get(queueIndex),
    position: audio.currentTime,
    playing: !audio.paused,
    savedAt: now,
  });
}

// Shared push logic — handles 409 version conflict with one refetch-and-retry
async function _doPushQueue(activeId: string, retryOnConflict = true): Promise<void> {
  const myId = get(localDeviceId);
  if (!myId || get(soloMode)) { _pushPending = false; return; }
  _pushPending = true;
  const tracks = get(queue);
  const index = get(queueIndex);
  try {
    const result = await api.setQueue(tracks, index, activeId, undefined, undefined, _knownQueueVersion);
    if (result.conflict && result.serverVersion !== undefined) {
      _knownQueueVersion = result.serverVersion;
      if (retryOnConflict) {
        await _doPushQueue(activeId, false); // one retry, no further recursion
      }
      return;
    }
    if (result.queue_version !== undefined) {
      _knownQueueVersion = result.queue_version;
    }
  } catch (e) {
    console.warn('[omniMux] Failed to push queue to server:', e);
  } finally {
    // Only clear if no newer push has been scheduled meanwhile
    if (!_pushTimer) _pushPending = false;
  }
}

// activeId: the device that should own playback after this push.
// Pass localDeviceId to claim ownership, or pass the current activeDeviceId to preserve it.
function schedulePushQueue(activeId: string) {
  if (_pushTimer) clearTimeout(_pushTimer);
  _pushPending = true;
  _pushTimer = setTimeout(() => {
    _pushTimer = null;
    _doPushQueue(activeId);
  }, 150);
}

// Returns the current active device ID, falling back to this device if none set.
function activeOrMe(): string {
  return get(activeDeviceId) || get(localDeviceId);
}

// Returns true if this device should be playing audio.
function isThisDeviceActive(): boolean {
  if (get(soloMode)) return true;
  const active = get(activeDeviceId);
  return !active || active === get(localDeviceId);
}

// Called by devices.ts when polling the server queue
export function applyServerQueueState(
  tracks: Track[],
  index: number,
  serverActiveDevice: string | null,
  seekTo: number | null = null,
  seekIssuedAt: number | null = null,
  queueVersion: number = 0,
) {
  if (get(soloMode)) return;
  if (get(suppressQueuePollApply)) return;
  // A local change is scheduled or in flight — the server hasn't seen it yet,
  // so this poll reflects pre-change state. Applying it would revert the change.
  if (_pushPending) return;
  // Stale in-flight poll response from before our last confirmed push
  if (queueVersion > 0 && queueVersion < _knownQueueVersion) return;
  // Track the latest confirmed server version for optimistic locking
  if (queueVersion > _knownQueueVersion) _knownQueueVersion = queueVersion;
  const myId = get(localDeviceId);
  activeDeviceId.set(serverActiveDevice);

  // First state after a page load. The queue below would otherwise read as "another
  // device changed the track" and restart it from zero, which is what a homescreen
  // relaunch used to look like. Put the track back where the session left it instead.
  if (_coldStart) {
    _coldStart = false;
    if (index >= 0 && index < tracks.length) {
      queue.set(tracks);
      queueIndex.set(index);
      const track = tracks[index];
      if (serverActiveDevice === myId) {
        restoreTrack(track, resumePlan(_lastSession, track.id, Date.now()));
      } else {
        currentTrack.set(track);
        if (track.streamUrl) {
          const a = getAudio();
          if (a.src !== track.streamUrl) a.src = track.streamUrl;
        }
      }
      return;
    }
  }

  if (serverActiveDevice === myId) {
    // We're active — apply remote track-list changes (e.g. another device added a song)
    const localTracks = get(queue);
    const changed =
      localTracks.length !== tracks.length ||
      localTracks.some((t, i) => t.id !== tracks[i]?.id);
    if (changed) {
      const curIdx = get(queueIndex);
      const prevTrackId = localTracks[curIdx]?.id;
      queue.set(tracks);
      if (curIdx >= tracks.length) queueIndex.set(tracks.length - 1);
      // Same index but different track — another device replaced the queue at this position
      if (index === curIdx && index >= 0 && index < tracks.length &&
          tracks[index].id !== prevTrackId) {
        playTrack(tracks[index]);
        return;
      }
    }
    // Apply remote index change (another device skipped / played a new queue).
    // Skip during a crossfade or within the blackout window after one — the local index
    // is already ahead of the server because the push is debounced; applying stale server
    // state here would revert the crossfade and replay the previous track.
    const localIdx = get(queueIndex);
    const now = Date.now();
    if (!_isCrossfading && now > _crossfadeBlackoutUntil && index !== localIdx && index >= 0 && index < tracks.length) {
      queueIndex.set(index);
      playTrack(tracks[index]);
    }
    // Apply remote seek command from another device
    if (seekTo !== null && seekIssuedAt !== null && seekIssuedAt > _lastAppliedSeekIssuedAt) {
      _lastAppliedSeekIssuedAt = seekIssuedAt;
      seek(seekTo);
    }
    return;
  }

  // Not the active device — sync display, silence audio
  if (tracks.length === 0) return;
  if (audio && !audio.paused) {
    audio.pause();
    isPlaying.set(false);
  }
  const localTracks = get(queue);
  const tracksChanged =
    localTracks.length !== tracks.length ||
    localTracks.some((t, i) => t.id !== tracks[i]?.id);
  if (tracksChanged) queue.set(tracks);
  const localIdx = get(queueIndex);
  if (index !== localIdx || tracksChanged) {
    queueIndex.set(index);
    if (index >= 0 && index < tracks.length) {
      const t = tracks[index];
      currentTrack.set(t);
      // Pre-load audio src so "Play here" can start instantly
      if (t.streamUrl) {
        const a = getAudio();
        if (a.src !== t.streamUrl) a.src = t.streamUrl;
      }
    }
  }
}

export async function refreshCurrentArt(albumId: string) {
  const track = get(currentTrack);
  if (!track || track.albumId !== albumId) return;
  const coverUrl = track.coverArt ? await coverArtUrl(track.coverArt) : undefined;
  const updated = { ...track, coverUrl, hqCoverUrl: undefined };
  currentTrack.set(updated);
  updateMediaSession(updated);
  fetchHqArtwork(updated);
}

function updateMediaSession(track: Track) {
  if (!('mediaSession' in navigator)) return;
  const artwork: MediaImage[] = [];
  if (track.coverUrl) {
    // Must be an absolute URL — the OS fetches artwork outside the page context
    const abs = new URL(track.coverUrl, window.location.href).href;
    artwork.push(
      { src: abs, sizes: '96x96' },
      { src: abs, sizes: '128x128' },
      { src: abs, sizes: '192x192' },
      { src: abs, sizes: '256x256' },
      { src: abs, sizes: '512x512' },
    );
  }
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: track.artist,
    album: track.album,
    artwork
  });
}

function setupMediaSession() {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.setActionHandler('play', () => {
    const myId = get(localDeviceId);
    if (myId) activeDeviceId.set(myId);
    _playIntent = true;
    getAudio().play();
    schedulePushQueue(myId || activeOrMe());
  });
  navigator.mediaSession.setActionHandler('pause', () => { _playIntent = false; getAudio().pause(); });
  navigator.mediaSession.setActionHandler('previoustrack', () => playPrev());
  navigator.mediaSession.setActionHandler('nexttrack', () => playNext());
  navigator.mediaSession.setActionHandler('seekto', (details) => {
    if (details.seekTime !== undefined) getAudio().currentTime = details.seekTime;
  });
  navigator.mediaSession.setActionHandler('seekforward', (details) => {
    const a = getAudio();
    a.currentTime = Math.min(a.duration, a.currentTime + (details.seekOffset ?? 10));
  });
  navigator.mediaSession.setActionHandler('seekbackward', (details) => {
    const a = getAudio();
    a.currentTime = Math.max(0, a.currentTime - (details.seekOffset ?? 10));
  });
}

// ── Scrobbling ──────────────────────────────────────────────────────────────
// Records plays in Navidrome's local DB (drives the history page + discover
// weighting). On by default; skipped for the shared guest account and on
// devices that aren't the active audio source.
let _scrobbleTrackId: string | null = null;
let _scrobbledThisTrack = false;
let _nowPlayingTrackId: string | null = null;

// Set right before currentTrack.set() in startCrossfade (Auto DJ's only entry
// point into a track change) and consumed synchronously by the subscribe
// callback below, so Auto DJ-selected tracks never pollute Navidrome's
// "recently played" / play-count history.
let _pendingAutoDJTrack = false;
let _currentTrackIsAutoDJ = false;

function scrobbleEnabled(): boolean {
  return isThisDeviceActive() && get(auth).role !== 'guest' && !_currentTrackIsAutoDJ;
}

// Counts the play once the track passes the standard threshold (50% or 4 min).
function maybeScrobble(ct: number, dur: number) {
  if (!dur || dur <= 0 || !scrobbleEnabled()) return;
  const track = get(currentTrack);
  if (!track) return;
  if (track.id !== _scrobbleTrackId) {
    _scrobbleTrackId = track.id;
    _scrobbledThisTrack = false;
  }
  if (_scrobbledThisTrack) return;
  if (ct >= Math.min(dur * 0.5, 240)) {
    _scrobbledThisTrack = true;
    subsonic.scrobble(track.id, true).catch(() => {});
  }
}

// "Now playing" ping on each new track.
currentTrack.subscribe((t) => {
  if (!t || t.id === _nowPlayingTrackId) return;
  _nowPlayingTrackId = t.id;
  _currentTrackIsAutoDJ = _pendingAutoDJTrack;
  _pendingAutoDJTrack = false;
  if (!scrobbleEnabled()) return;
  subsonic.scrobble(t.id, false).catch(() => {});
});

// Re-establish the audio stream after a network interruption (e.g. wifi→cell).
// The in-flight HTTP connection to Navidrome dies on an interface change and the
// <audio> element won't recover on its own, so we re-mint the stream URL (fresh
// salt) and resume from the last known position.
export async function recoverPlayback() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (_recovering || _isCrossfading || !_playIntent) return;
  if (!isThisDeviceActive()) return;
  const track = get(currentTrack);
  if (!track || track.streamUrl?.startsWith('blob:')) return;
  const a = getAudio();
  // Already playing fine — nothing to recover.
  if (!a.paused && a.readyState >= 3) return;
  // The element buffered through the stall on its own; reloading now would cut off
  // playback that has already recovered.
  if (!a.paused && advancedPast(_recoverFromPosition, a.currentTime, STALL_PROGRESS_SECONDS)) {
    _recoverAttempts = 0;
    return;
  }

  _recoverAttempts++;
  _recovering = true;
  const pos = get(currentTime);
  _recoverFromPosition = pos;
  try {
    const fresh = await streamUrl(track.id);
    a.src = fresh;
    a.volume = get(volume);
    const resume = () => {
      if (pos > 0 && Math.abs(a.currentTime - pos) > 1) {
        try { a.currentTime = pos; } catch {}
      }
      a.play().catch(() => {});
      _recovering = false;
    };
    a.addEventListener('loadedmetadata', resume, { once: true });
    // loadedmetadata never fires on a stream that fails to load. Without this backstop
    // the flag stays set and blocks every later recovery for the life of the page.
    setTimeout(() => { _recovering = false; }, RECOVERY_TIMEOUT_MS);
    a.load();
  } catch {
    _recovering = false;
  }
}

// minDelay is a floor — repeated failures stretch the wait via the backoff. The first
// scheduled attempt wins: later stall/error events must not keep pushing it out, and
// _recoverFromPosition has to stay anchored to where playback actually got stuck.
function scheduleRecover(minDelay = 500) {
  if (_recoverTimer) return;
  _recoverFromPosition = audio?.currentTime ?? 0;
  const delay = Math.max(minDelay, backoffDelay(_recoverAttempts));
  _recoverTimer = setTimeout(() => { _recoverTimer = null; recoverPlayback(); }, delay);
}

export function getAudio(): HTMLAudioElement {
  if (!audio && typeof window !== 'undefined') {
    audio = new Audio();
    audio.addEventListener('error', () => { if (_playIntent) scheduleRecover(); });
    audio.addEventListener('stalled', () => {
      if (_playIntent && typeof navigator !== 'undefined' && navigator.onLine) scheduleRecover(1500);
    });
    audio.addEventListener('timeupdate', () => {
      currentTime.set(audio!.currentTime);
      // Reset the backoff only once a reload has held for a while. A 'playing' event
      // would reset it after the single second of audio that precedes the next stall,
      // which is the loop the backoff exists to break.
      if (_recoverAttempts > 0 &&
          advancedPast(_recoverFromPosition, audio!.currentTime, HEALTHY_PLAYBACK_SECONDS)) {
        _recoverAttempts = 0;
      }
      if ('mediaSession' in navigator && audio!.duration) {
        navigator.mediaSession.setPositionState({
          duration: audio!.duration,
          playbackRate: audio!.playbackRate,
          position: audio!.currentTime
        });
      }
      _crossfadeChecker?.(audio!.currentTime, audio!.duration);
      maybeScrobble(audio!.currentTime, audio!.duration);
      persistSession();
    });
    audio.addEventListener('durationchange', () => duration.set(audio!.duration || 0));
    audio.addEventListener('ended', () => { if (!_isCrossfading) playNext(); });
    audio.addEventListener('pause', () => {
      isPlaying.set(false);
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
      persistSession(true);
    });
    audio.addEventListener('play', () => {
      isPlaying.set(true);
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
      persistSession(true);
    });
    // The last write before the app is backgrounded or killed: 'pagehide' is the only
    // event Android reliably delivers, and timeupdate stops firing once we're hidden.
    window.addEventListener('pagehide', () => persistSession(true));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') persistSession(true);
    });
    setupMediaSession();
  }
  return audio!;
}

export async function songToTrack(song: Song): Promise<Track> {
  const local = await offlineMedia(song.id).catch(() => null);
  const [sUrl, cUrl] = await Promise.all([
    local ? local.audioUrl : streamUrl(song.id),
    local?.coverUrl ?? (song.coverArt ? coverArtUrl(song.coverArt) : Promise.resolve(undefined)),
  ]);
  return {
    id: song.id,
    title: song.title,
    artist: song.artist,
    artistId: song.artistId,
    album: song.album,
    albumId: song.albumId,
    coverArt: song.coverArt,
    duration: song.duration,
    streamUrl: sUrl,
    coverUrl: cUrl,
    bpm: song.bpm,
  };
}

export async function playSong(song: Song) {
  const track = await songToTrack(song);
  playTrack(track);
}

// playTrack always claims this device as active and starts audio.
// Only call this when you intend to actually play audio here.
export function playTrack(track: Track) {
  const a = getAudio();
  // Anything the user starts here supersedes whatever the last session was doing.
  _coldStart = false;
  const myId = get(localDeviceId);
  if (myId) activeDeviceId.set(myId);
  // A new track is a clean slate: drop any recovery pending against the old stream.
  if (_recoverTimer) { clearTimeout(_recoverTimer); _recoverTimer = null; }
  _recoverAttempts = 0;
  _recoverFromPosition = 0;
  currentTrack.set(track);
  updateMediaSession(track);
  if (track.streamUrl) {
    _playIntent = true;
    a.src = track.streamUrl;
    a.volume = get(volume);
    // A backgrounded tab can reject this (throttled fetch/decode for the new
    // track) with no 'error' event to follow it up — without this catch,
    // scheduleRecover never runs and playback dies silently at the boundary.
    // AbortError means a newer load superseded this one before it resolved
    // (e.g. the queue poll racing a local track change) — routine, and that
    // newer load owns recovery if it needs it. Don't treat it as a stall.
    a.play().catch((err) => {
      if (_playIntent && err?.name !== 'AbortError') scheduleRecover();
    });
  }
  fetchHqArtwork(track);
}

// Fetch HQ art in the background — doesn't block playback.
// Token prevents a slow response from an earlier track clobbering the current one.
function fetchHqArtwork(track: Track) {
  if (track.hqCoverUrl || hasCoverOverride(track.albumId)) return;
  const token = ++_artworkFetchToken;
  fetchItunesArtwork(track.artist, track.album).then((url) => {
    if (!url || token !== _artworkFetchToken) return;
    if (get(currentTrack)?.id === track.id) {
      currentTrack.update((t) => t ? { ...t, hqCoverUrl: url } : t);
    }
  });
}

// Put a track back as it was before the page reloaded: same position, and playing
// only if it was playing. Unlike playTrack this never claims the active device —
// the server already says this device owns playback, that's why we're restoring.
function restoreTrack(track: Track, plan: ResumePlan) {
  const a = getAudio();
  currentTrack.set(track);
  updateMediaSession(track);
  currentTime.set(plan.position);
  if (track.streamUrl) {
    a.src = track.streamUrl;
    a.volume = get(volume);
    if (plan.position > 0) {
      // currentTime doesn't stick until the element knows how long the track is.
      // The element is shared, so a seek that arrives after the track has moved on
      // (slow metadata, a queue change from another device) has to be dropped.
      a.addEventListener('loadedmetadata', () => {
        if (get(currentTrack)?.id !== track.id) return;
        try { a.currentTime = plan.position; } catch { /* unseekable stream */ }
      }, { once: true });
    }
    if (plan.playing) {
      _playIntent = true;
      // Autoplay may be refused on a fresh page — the track still waits at the
      // right position for the play button.
      a.play().catch(() => { _playIntent = false; });
    }
  }
  fetchHqArtwork(track);
}

export async function playQueue(songs: Song[], startIndex = 0) {
  const EAGER = Math.max(startIndex + 1, 15);
  const eagerSongs = songs.slice(0, EAGER);
  const restSongs = songs.slice(EAGER);

  const tracks = await Promise.all(eagerSongs.map(songToTrack));
  queue.set(tracks);
  queueIndex.set(startIndex);
  if (isThisDeviceActive()) {
    if (tracks[startIndex]) playTrack(tracks[startIndex]);
    schedulePushQueue(get(localDeviceId));
  } else {
    if (tracks[startIndex]) currentTrack.set(tracks[startIndex]);
    schedulePushQueue(activeOrMe());
  }

  // Resolve remaining tracks in small batches without blocking playback
  if (restSongs.length > 0) {
    (async () => {
      const BATCH = 20;
      for (let i = 0; i < restSongs.length; i += BATCH) {
        const batch = await Promise.all(restSongs.slice(i, i + BATCH).map(songToTrack));
        queue.update((q) => [...q, ...batch]);
      }
      // Push the full track list — the eager push may have fired with only the
      // first slice, and a poll against that would truncate the local queue.
      schedulePushQueue(activeOrMe());
    })();
  }
}

export function togglePlay() {
  const a = getAudio();
  if (a.paused) {
    // Pressing play is an explicit intent to play on this device — claim active
    const myId = get(localDeviceId);
    if (myId) activeDeviceId.set(myId);
    _playIntent = true;
    a.play();
    schedulePushQueue(myId || activeOrMe());
  } else {
    _playIntent = false;
    a.pause();
  }
}

// Explicitly transfer audio playback to this device
export function claimPlayback() {
  const myId = get(localDeviceId);
  if (!myId) return;
  activeDeviceId.set(myId);
  _playIntent = true;
  const a = getAudio();
  if (a.src) {
    a.volume = get(volume);
    a.play();
  } else {
    const track = get(currentTrack);
    if (track?.streamUrl) {
      a.src = track.streamUrl;
      a.volume = get(volume);
      a.play();
    }
  }
  schedulePushQueue(myId);
}

export function seek(time: number) {
  // Optimistic store update — the audio element's timeupdate confirms shortly after
  currentTime.set(time);
  const a = getAudio();
  a.currentTime = time;
}

// Sends a seek command to the active device (when this device is not the player)
export function seekOnActiveDevice(time: number) {
  const activeId = get(activeDeviceId);
  if (!activeId) return;
  const tracks = get(queue);
  const index = get(queueIndex);
  const issuedAt = Date.now(); // millisecond precision to prevent ordering issues within the same second
  // Optimistically update local display
  currentTime.set(time);
  try {
    api.setQueue(tracks, index, activeId, time, issuedAt);
  } catch {}
}

export function setVolume(v: number) {
  volume.set(v);
  if (!_isCrossfading) {
    const a = getAudio();
    a.volume = v;
  }
}

export function playNext() {
  if (_isCrossfading) return;
  const q = get(queue);
  const idx = get(queueIndex);
  const loopMode = get(loop);
  const shuffleOn = get(shuffle);
  const active = isThisDeviceActive();

  function playOrRoute(track: Track, newIdx: number) {
    queueIndex.set(newIdx);
    if (active) {
      playTrack(track);
      schedulePushQueue(get(localDeviceId));
    } else {
      currentTrack.set(track);
      schedulePushQueue(activeOrMe());
    }
  }

  if (loopMode === 'one') {
    playOrRoute(q[idx], idx);
    return;
  }

  if (shuffleOn && q.length > 1) {
    let next;
    do { next = Math.floor(Math.random() * q.length); } while (next === idx);
    playOrRoute(q[next], next);
    return;
  }

  if (idx < q.length - 1) {
    playOrRoute(q[idx + 1], idx + 1);
  } else if (loopMode === 'all') {
    playOrRoute(q[0], 0);
  } else {
    if (active) { _playIntent = false; isPlaying.set(false); }
  }
}

export function toggleShuffle() {
  shuffle.update((s) => !s);
}

export function cycleLoop() {
  loop.update((l) => l === 'none' ? 'all' : l === 'all' ? 'one' : 'none');
}

export function playPrev() {
  const a = getAudio();
  if (a && a.currentTime > 3) {
    a.currentTime = 0;
    return;
  }
  const idx = get(queueIndex);
  if (idx > 0) {
    const prev = idx - 1;
    const track = get(queue)[prev];
    queueIndex.set(prev);
    if (isThisDeviceActive()) {
      playTrack(track);
      schedulePushQueue(get(localDeviceId));
    } else {
      currentTrack.set(track);
      schedulePushQueue(activeOrMe());
    }
  }
}

export function addToQueue(track: Track) {
  queue.update((q) => [...q, track]);
  schedulePushQueue(activeOrMe()); // never steals active
}

export async function addSongToQueue(song: Song) {
  const track = await songToTrack(song);
  queue.update((q) => [...q, track]);
  schedulePushQueue(activeOrMe()); // never steals active
}

export function clearQueue() {
  queue.set([]);
  queueIndex.set(-1);
  if (isThisDeviceActive()) isPlaying.set(false);
  schedulePushQueue(activeOrMe());
}

export function removeFromQueue(index: number) {
  const q = get(queue);
  const idx = get(queueIndex);
  const newQ = [...q];
  newQ.splice(index, 1);
  queue.set(newQ);

  if (newQ.length === 0) {
    queueIndex.set(-1);
    if (isThisDeviceActive()) isPlaying.set(false);
  } else if (index === idx) {
    const next = Math.min(idx, newQ.length - 1);
    queueIndex.set(next);
    if (isThisDeviceActive()) {
      playTrack(newQ[next]);
    } else {
      currentTrack.set(newQ[next]);
    }
  } else if (index < idx) {
    queueIndex.set(idx - 1);
  }
  schedulePushQueue(activeOrMe());
}

export function reorderQueue(from: number, to: number) {
  if (from === to) return;
  const idx = get(queueIndex);
  const newQ = [...get(queue)];
  const [item] = newQ.splice(from, 1);
  newQ.splice(to, 0, item);
  queue.set(newQ);

  if (idx === from) {
    queueIndex.set(to);
  } else if (from < to && idx > from && idx <= to) {
    queueIndex.set(idx - 1);
  } else if (from > to && idx >= to && idx < from) {
    queueIndex.set(idx + 1);
  }
  schedulePushQueue(activeOrMe());
}

export function jumpToQueue(index: number) {
  const q = get(queue);
  if (index >= 0 && index < q.length) {
    queueIndex.set(index);
    if (isThisDeviceActive()) {
      playTrack(q[index]);
      schedulePushQueue(get(localDeviceId));
    } else {
      currentTrack.set(q[index]);
      schedulePushQueue(activeOrMe());
    }
  }
}

export function formatTime(seconds: number): string {
  if (!seconds || isNaN(seconds)) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// Preload the next track onto crossfadeAudio silently so it's buffered
// before the crossfade window begins. Call this ~10s before the fade.
// seekOffset: start playing from this many seconds into the track (for personality skip-intro).
export function preloadCrossfadeTrack(track: Track, seekOffset = 0) {
  if (!track.streamUrl || typeof window === 'undefined') return;
  if (!crossfadeAudio) crossfadeAudio = new Audio();
  const cf = crossfadeAudio;
  if (cf.src === track.streamUrl) return; // already loaded
  cf.src = track.streamUrl;
  cf.volume = 0;
  setElementRate(cf, 1.0);
  cf.play()
    .then(() => {
      if (seekOffset > 0) cf.currentTime = seekOffset;
    })
    .catch(() => {});
}

// seekOffset: start the incoming track from this many seconds in (personality skip-intro).
// pitchSlop: add ±pitchSlop random variance to beatmatch playback rate for a live DJ feel.
export function startCrossfade(nextIdx: number, durationSecs: number, doBeatmatch: boolean, seekOffset = 0, pitchSlop = 0.012) {
  if (_isCrossfading) return;
  const q = get(queue);
  const nextTrack = q[nextIdx];
  if (!nextTrack?.streamUrl) return;

  _isCrossfading = true;
  // Issue 1: push queue immediately (no debounce) so server index is correct before
  // the first poll fires, preventing other devices from reverting the crossfade.
  {
    const myIdNow = get(localDeviceId);
    if (myIdNow && !get(soloMode)) {
      _doPushQueue(myIdNow).catch((e) => console.warn('[omniMux] Failed crossfade-start push:', e));
    }
  }
  // Safety valve: release the lock if the crossfade takes longer than expected
  // (e.g. canplay never fires on a failed load). Give it the full fade duration + 15s buffer.
  if (_crossfadeSafetyTimer) clearTimeout(_crossfadeSafetyTimer);
  _crossfadeSafetyTimer = setTimeout(() => {
    if (_isCrossfading) {
      console.warn('[omniMux] Crossfade safety timeout — resetting _isCrossfading');
      _isCrossfading = false;
      _crossfadeBlackoutUntil = Date.now() + CROSSFADE_BLACKOUT_MS;

      // Issue 3: attempt audio recovery instead of leaving it dead
      const primary = audio;
      const cf = crossfadeAudio;
      if (primary && primary.src) {
        primary.volume = get(volume);
        primary.play().catch(() => {
          // Primary failed — try to take over from crossfade audio if it's still playing
          if (cf && !cf.paused && cf.src) {
            primary.src = cf.src;
            primary.currentTime = cf.currentTime;
            primary.volume = get(volume);
            primary.play().catch(() => {
              console.error('[omniMux] Crossfade recovery failed — audio is dead');
            });
          }
        });
      } else if (cf && !cf.paused && cf.src) {
        if (primary) {
          primary.src = cf.src;
          primary.currentTime = cf.currentTime;
          primary.volume = get(volume);
          primary.play().catch(() => {});
        }
      }
      // Clean up crossfade audio regardless
      if (cf) {
        cf.pause();
        cf.src = '';
        cf.volume = 0;
      }
      if (_crossfadeTimerId !== null) {
        clearTimeout(_crossfadeTimerId);
        _crossfadeTimerId = null;
      }
    }
    _crossfadeSafetyTimer = null;
  }, (durationSecs + 15) * 1000);

  if (!crossfadeAudio && typeof window !== 'undefined') {
    crossfadeAudio = new Audio();
  }
  if (!crossfadeAudio) return;

  const cf = crossfadeAudio;

  // Pitch-match BPM: lock the incoming track's tempo to the outgoing track.
  // pitchSlop adds a tiny drift so the blend sounds like a human DJ.
  const currentBpm = get(currentTrack)?.bpm;
  const nextBpm = nextTrack.bpm;
  const target = get(tempoTarget);
  const tempoLocked = target !== null;
  const beatLocked = tempoLocked || doBeatmatch;
  let rawRate = tempoLocked
    ? rateFor(nextBpm, target)
    : (doBeatmatch && currentBpm && nextBpm && nextBpm > 0)
      ? currentBpm / nextBpm
      : 1.0;
  // Normalize half/double-time BPM tag errors: clamp to ±25% of 1.0.
  // Outside that range the metadata is almost certainly wrong octave.
  if (!tempoLocked && doBeatmatch && currentBpm && nextBpm) {
    while (rawRate > 1.25) rawRate /= 2;
    while (rawRate < 0.8)  rawRate *= 2;
  }
  const endRate = tempoLocked ? rawRate : 1.0;
  let startPlaybackRate = rawRate;
  if (beatLocked && pitchSlop > 0) {
    startPlaybackRate *= 1 + (Math.random() - 0.5) * pitchSlop * 2;
  }
  setElementRate(cf, startPlaybackRate);

  function beginFade() {
    // Seek cf to skip-intro offset if not already there
    if (seekOffset > 0 && cf.currentTime < seekOffset - 1) {
      cf.currentTime = seekOffset;
    }

    // Beat phase alignment: snap cf's position so its next beat coincides with
    // primary's next beat. Both tracks now share the same real-time beat period
    // (because cf's rate = currentBpm/nextBpm), so aligning phase once at fade
    // start locks them together. pitchSlop then lets them drift naturally.
    if (beatLocked && currentBpm && nextBpm && nextBpm > 0) {
      const primary = getAudio();
      const primaryBeatPeriod = 60 / currentBpm;       // seconds per beat on primary
      const cfBeatPeriod      = 60 / nextBpm;          // seconds per beat in cf's own time
      const primaryPhase      = primary.currentTime % primaryBeatPeriod; // how far into current beat
      // Where in cf's beat cycle we need to be so the next beat lines up in real time:
      // primaryPhase (track-time) → real time via primary's rate → cf-time via cf's rate
      const targetCfPhase = (primaryPhase / primary.playbackRate) * rawRate;
      const currentCfPhase    = cf.currentTime % cfBeatPeriod;
      const aligned = cf.currentTime - currentCfPhase + targetCfPhase;
      // Don't seek before the skip-intro offset; add one beat period if needed
      cf.currentTime = aligned >= seekOffset ? aligned : aligned + cfBeatPeriod;
    }

    const startTime = performance.now();
    const totalMs = durationSecs * 1000;
    const primary = getAudio();
    const startVol = primary.volume;

    function fade(now: number) {
      const t = Math.min((now - startTime) / totalMs, 1);
      const eased = t * t * (3 - 2 * t); // smoothstep
      const vol = get(volume);
      primary.volume = (1 - eased) * startVol;
      cf.volume = eased * vol;
      // Hold the BPM lock for the first 65% of the fade, then gradually release
      // to 1.0 over the tail — stays tight while both tracks are audible.
      const RELEASE_POINT = 0.65;
      const releaseT = Math.max(0, (t - RELEASE_POINT) / (1 - RELEASE_POINT));
      const releaseEased = releaseT * releaseT * (3 - 2 * releaseT);
      cf.playbackRate = startPlaybackRate + (endRate - startPlaybackRate) * releaseEased;

      if (t < 1) {
        _crossfadeTimerId = setTimeout(() => fade(performance.now()), 16);
      } else {
        // Transfer playback back to primary (keeps Web Audio analyser chain intact).
        // We load primary with the same URL now so it buffers during the fade. Seek to
        // cf's live position right before switching so there's no gap or time-jump.
        const nextUrl = nextTrack.streamUrl!;
        primary.volume = 0;

        function finishTransfer() {
          // Sync to wherever cf is right now, then hand off
          const syncTime = cf.currentTime;
          primary.currentTime = syncTime;
          setElementRate(primary, rateFor(nextTrack.bpm, get(tempoTarget)));
          primary.volume = get(volume);
          primary.play()
            .then(() => {
              cf.pause();
              cf.src = '';
              cf.volume = 0;
              setElementRate(cf, 1.0);
              _isCrossfading = false;
              _crossfadeTimerId = null;
              // Issue 10: set blackout window and push immediately so server has the
              // correct index before the next poll, preventing other devices from reverting.
              _crossfadeBlackoutUntil = Date.now() + CROSSFADE_BLACKOUT_MS;
              const myIdFinish = get(localDeviceId);
              if (myIdFinish && !get(soloMode)) {
                _doPushQueue(myIdFinish).catch((e) => console.warn('[omniMux] Failed crossfade-end push:', e));
              }
            })
            .catch(() => {
              _isCrossfading = false;
              _crossfadeBlackoutUntil = Date.now() + CROSSFADE_BLACKOUT_MS;
            });
        }

        if (primary.src !== nextUrl) {
          primary.src = nextUrl;
        }

        if (primary.readyState >= 3) {
          finishTransfer();
        } else {
          primary.addEventListener('canplay', finishTransfer, { once: true });
          primary.play().catch(() => {});
        }

        queueIndex.set(nextIdx);
        _pendingAutoDJTrack = true;
        currentTrack.set(nextTrack);
        updateMediaSession(nextTrack);
        // Claim ownership — the actual server push happens in finishTransfer once
        // primary.play() succeeds, so we don't push a stale index before transfer.
        const myId = get(localDeviceId);
        if (myId) activeDeviceId.set(myId);

        if (!nextTrack.hqCoverUrl && !hasCoverOverride(nextTrack.albumId)) {
          const token = ++_artworkFetchToken;
          fetchItunesArtwork(nextTrack.artist, nextTrack.album).then((url) => {
            if (!url || token !== _artworkFetchToken) return;
            if (get(currentTrack)?.id === nextTrack.id) {
              currentTrack.update((t) => t ? { ...t, hqCoverUrl: url } : t);
            }
          });
        }
      }
    }
    _crossfadeTimerId = setTimeout(() => fade(performance.now()), 16);
  }

  // If already preloaded and playing, start fade immediately
  if (cf.src === nextTrack.streamUrl && !cf.paused) {
    cf.volume = 0;
    beginFade();
  } else {
    // Load and play, then begin fade
    if (cf.src !== nextTrack.streamUrl) {
      cf.src = nextTrack.streamUrl;
      cf.volume = 0;
      if (seekOffset > 0) {
        cf.addEventListener('canplay', () => { cf.currentTime = seekOffset; }, { once: true });
      }
    }
    cf.play().then(beginFade).catch(() => { _isCrossfading = false; });
  }
}

export function stopCrossfade() {
  if (_crossfadeSafetyTimer) { clearTimeout(_crossfadeSafetyTimer); _crossfadeSafetyTimer = null; }
  if (_crossfadeTimerId !== null) {
    clearTimeout(_crossfadeTimerId);
    _crossfadeTimerId = null;
  }
  if (crossfadeAudio) {
    crossfadeAudio.pause();
    crossfadeAudio.src = '';
    crossfadeAudio.volume = 0;
    setElementRate(crossfadeAudio, 1.0);
  }
  _isCrossfading = false;
  if (audio) {
    audio.volume = get(volume);
    applyTempo();
  }
}

function setElementRate(el: HTMLAudioElement, rate: number) {
  el.preservesPitch = get(keylock) || get(tempoTarget) === null;
  el.defaultPlaybackRate = rate;
  el.playbackRate = rate;
}

function applyTempo() {
  if (!audio || _isCrossfading) return;
  setElementRate(audio, rateFor(get(currentTrack)?.bpm, get(tempoTarget)));
}

tempoTarget.subscribe(applyTempo);
keylock.subscribe(applyTempo);
currentTrack.subscribe(applyTempo);
