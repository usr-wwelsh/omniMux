import { get } from 'svelte/store';
import { auth, logout } from './auth';
import type { UpdateStatus, UpdateProgress, ApplyUpdateResult } from './updateBanner';

const API_BASE = '';

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const { token } = get(auth);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (res.status === 401) {
    logout();
    throw new Error('Unauthorized');
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

export function thumbUrl(url: string): string {
  if (!url) return '';
  return `/api/search/thumb?url=${encodeURIComponent(url)}`;
}

export function coverPreviewUrl(url: string): string {
  return `/api/covers/preview?url=${encodeURIComponent(url)}`;
}

export interface YouTubeResult {
  youtube_id: string;
  title: string;
  artist: string;
  duration: number;
  thumbnail_url: string;
  url: string;
  album: string;
}

export interface DownloadStatus {
  id: number;
  youtube_id: string;
  title: string;
  artist: string;
  status: string;
  progress: number;
  mood: string | null;
  bpm: number | null;
  energy: number | null;
  key: string | null;
  genre: string | null;
  error: string | null;
}

export interface DownloadResponse {
  download_id: number;
  status: string;
  already_cached: boolean;
}

export interface YouTubeAlbumResult {
  playlist_id: string;
  title: string;
  artist: string;
  track_count: number;
  thumbnail_url: string;
  url: string;
}

export interface PlaylistImportResponse {
  queued: number;
  download_ids: number[];
  playlist_name: string | null;
}

export interface ArtistContext {
  name: string;
  bio: string;
  url: string;
  tags: string[];
  similar: { name: string; url: string }[];
  type: string;
  origin: string;
  country: string;
  began: string;
  ended: string;
  members: string[];
  member_of: string[];
  found: boolean;
}

export interface AlbumContext {
  name: string;
  artist: string;
  wiki: string;
  url: string;
  tags: string[];
  found: boolean;
}

export interface VideoImportResponse {
  download_id: number;
  status: string;
  already_cached: boolean;
  title: string | null;
  artist: string | null;
}

export interface ChannelPlaylist {
  id: string;
  title: string;
  track_count: number;
  thumbnail_url: string | null;
  url: string;
}

export interface ChannelImportResponse {
  queued: number;
  already_cached: number;
  failed_playlists: number;
}

export interface DeviceTrackInfo {
  id: string;
  title: string;
  artist: string;
  album: string;
  cover_url: string | null;
  duration: number;
}

export interface DeviceSession {
  device_id: string;
  device_name: string;
  track: DeviceTrackInfo | null;
  is_playing: boolean;
  current_time: number;
  updated_at: string;
  is_reconnecting: boolean;
  // Set client-side when the poll response was received, for position extrapolation
  received_at_ms?: number;
}

export interface DeviceHeartbeat {
  device_id: string;
  device_name: string;
  device_type?: string;
  os?: string;
  browser?: string;
  track: DeviceTrackInfo | null;
  is_playing: boolean;
  current_time: number;
}

export interface KnownDevice {
  device_id: string;
  device_name: string;
  device_type: string;
  os: string;
  browser: string;
  first_seen: string;
  last_seen: string;
  is_active: boolean;
}

export interface QueueTrack {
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
}

export interface QueueState {
  tracks: QueueTrack[];
  index: number;
  active_device_id: string | null;
  seek_to: number | null;
  seek_issued_at: number | null;
  queue_version: number;
}

export interface CoverSuggestion {
  url: string;
  source: string;
}

export interface DiscoverResult {
  artist: string;
  title: string;
  image_url: string;
  score: number;
  seed_artist: string;
}

export interface TaggerTrack {
  file_path: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  year: string;
  duration: number;
  added_date: number;
  ignore_in_autodj: boolean;
}

export const api = {
  saveWrapped: (year: number, counts: Record<string, number>) =>
    request<{ year: number; seed: number; counts: Record<string, number>; previous: Record<string, number> }>(
      `/api/wrapped/${year}`, { method: 'POST', body: JSON.stringify({ counts }) },
    ),

  async login(username: string, password: string): Promise<{ token: string; username: string; role: string }> {
    return request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
  },

  async guestStatus(): Promise<{ enabled: boolean }> {
    const res = await fetch('/api/auth/guest/status');
    if (!res.ok) return { enabled: false };
    return res.json();
  },

  async guestLogin(): Promise<{ token: string; username: string; role: string }> {
    const res = await fetch('/api/auth/guest/login', { method: 'POST' });
    if (!res.ok) throw new Error('Guest login failed');
    return res.json();
  },

  async setGuestEnabled(enabled: boolean): Promise<void> {
    return request('/api/auth/guest/enabled', {
      method: 'PUT',
      body: JSON.stringify({ enabled }),
    });
  },

  async searchYouTube(query: string, limit = 50): Promise<YouTubeResult[]> {
    return request(`/api/search/youtube?q=${encodeURIComponent(query)}&limit=${limit}`);
  },

  async searchYouTubeAlbums(query: string, limit = 10): Promise<YouTubeAlbumResult[]> {
    return request(`/api/search/youtube/albums?q=${encodeURIComponent(query)}&limit=${limit}`);
  },

  async getArtistYouTubeAlbums(artist: string, limit = 200, quick = false): Promise<YouTubeAlbumResult[]> {
    return request(`/api/search/youtube/artist-albums?artist=${encodeURIComponent(artist)}&limit=${limit}&quick=${quick}`);
  },

  async getArtistTopicTracks(artist: string, limit = 2000): Promise<YouTubeResult[]> {
    return request(`/api/search/youtube/artist-tracks?artist=${encodeURIComponent(artist)}&limit=${limit}`);
  },

  async getYouTubeAlbumTracks(artist: string, album: string): Promise<YouTubeResult[]> {
    return request(`/api/search/youtube/album-tracks?artist=${encodeURIComponent(artist)}&album=${encodeURIComponent(album)}`);
  },

  async getPlaylistTracks(playlistUrl: string, artist = ''): Promise<YouTubeResult[]> {
    return request(`/api/search/youtube/playlist-tracks?url=${encodeURIComponent(playlistUrl)}&artist=${encodeURIComponent(artist)}`);
  },

  async startDownload(youtube_url: string, youtube_id: string, title: string, artist: string, album?: string): Promise<DownloadResponse> {
    return request('/api/download', {
      method: 'POST',
      body: JSON.stringify({ youtube_url, youtube_id, title, artist, album: album ?? null }),
    });
  },

  async getDownloadStatus(id: number): Promise<DownloadStatus> {
    return request(`/api/download/status/${id}`);
  },

  async cancelDownload(id: number): Promise<void> {
    return request(`/api/download/${id}/cancel`, { method: 'POST' });
  },

  async getDownloads(): Promise<DownloadStatus[]> {
    return request('/api/downloads');
  },

  async getCoverOverrides(): Promise<{ albums: string[]; version: number }> {
    return request('/api/covers');
  },

  async getCoverSuggestions(artist: string, album: string): Promise<CoverSuggestion[]> {
    const params = new URLSearchParams({ artist, album });
    return request(`/api/covers/suggestions?${params}`);
  },

  async uploadCover(albumId: string, image: Blob): Promise<void> {
    await request(`/api/covers/${encodeURIComponent(albumId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': image.type || 'image/jpeg' },
      body: image,
    });
  },

  async pickCover(albumId: string, url: string): Promise<void> {
    await request(`/api/covers/${encodeURIComponent(albumId)}/from-url`, {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
  },

  async resetCover(albumId: string): Promise<void> {
    await request(`/api/covers/${encodeURIComponent(albumId)}`, { method: 'DELETE' });
  },

  async getCachedIds(): Promise<string[]> {
    return request('/api/cached');
  },

  async importPlaylist(
    playlist_url: string,
    playlist_name?: string,
    album?: string,
    album_artist?: string,
  ): Promise<PlaylistImportResponse> {
    return request('/api/import/playlist', {
      method: 'POST',
      body: JSON.stringify({
        playlist_url,
        playlist_name: playlist_name || null,
        album: album || null,
        album_artist: album_artist || null,
      }),
    });
  },

  async importVideo(video_url: string): Promise<VideoImportResponse> {
    return request('/api/import/video', {
      method: 'POST',
      body: JSON.stringify({ video_url }),
    });
  },

  async getChannelPlaylists(url: string): Promise<ChannelPlaylist[]> {
    return request(`/api/youtube/channel-playlists?url=${encodeURIComponent(url)}`);
  },

  async importChannel(playlists: Array<{ url: string; name: string }>): Promise<ChannelImportResponse> {
    return request('/api/import/channel', {
      method: 'POST',
      body: JSON.stringify({ playlists }),
    });
  },

  async deviceHeartbeat(payload: DeviceHeartbeat): Promise<void> {
    return request('/api/devices/heartbeat', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async getDevices(): Promise<DeviceSession[]> {
    return request('/api/devices');
  },

  async getKnownDevices(): Promise<KnownDevice[]> {
    return request('/api/devices/known');
  },

  async forgetDevice(device_id: string): Promise<{ ok: boolean; token: string }> {
    return request(`/api/devices/known/${encodeURIComponent(device_id)}`, { method: 'DELETE' });
  },

  async getQueue(): Promise<QueueState> {
    return request('/api/queue');
  },

  async setQueue(
    tracks: QueueTrack[],
    index: number,
    active_device_id: string,
    seek_to?: number,
    seek_issued_at?: number,
    queue_version?: number,
  ): Promise<{ ok: boolean; queue_version?: number; conflict?: boolean; serverVersion?: number }> {
    const { token } = get(auth);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
    };
    const res = await fetch('/api/queue', {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        tracks, index, active_device_id,
        seek_to: seek_to ?? null,
        seek_issued_at: seek_issued_at ?? null,
        queue_version: queue_version ?? null,
      }),
    });
    if (res.status === 409) {
      const body = await res.json().catch(() => ({}));
      return { ok: false, conflict: true, serverVersion: body.detail?.queue_version };
    }
    if (res.status === 401) { logout(); throw new Error('Unauthorized'); }
    if (!res.ok) { const body = await res.json().catch(() => ({})); throw new Error(body.detail || `HTTP ${res.status}`); }
    const data = await res.json();
    return { ok: true, queue_version: data.queue_version };
  },

  async enrichSongs(
    songs: Array<{ title: string; artist: string }>,
  ): Promise<Array<{ title: string; artist: string; mood?: string; energy?: number; key?: string; bpm?: number }>> {
    return request('/api/songs/enrich', {
      method: 'POST',
      body: JSON.stringify({ songs }),
    });
  },

  async syncMoodPlaylists(): Promise<{ synced: Record<string, number> }> {
    return request('/api/playlists/sync-moods', { method: 'POST' });
  },

  async backfillMoods(): Promise<{ updated: number; total: number }> {
    return request('/api/playlists/backfill-moods', { method: 'POST' });
  },

  async getTaggerTracks(limit?: number): Promise<TaggerTrack[]> {
    const url = limit ? `/api/tagger/tracks?limit=${limit}` : '/api/tagger/tracks';
    return request(url);
  },

  async writeTags(file_paths: string[], tags: Record<string, string>): Promise<{ updated: number; errors: string[] }> {
    return request('/api/tagger/tags', {
      method: 'POST',
      body: JSON.stringify({ file_paths, tags }),
    });
  },

  async deleteTracks(file_paths: string[]): Promise<{ deleted: number; errors: string[] }> {
    return request('/api/tagger/delete', {
      method: 'POST',
      body: JSON.stringify({ file_paths }),
    });
  },

  async setTrackFlags(file_paths: string[], ignore_in_autodj: boolean): Promise<{ updated: number; errors: string[] }> {
    return request('/api/tagger/flags', {
      method: 'POST',
      body: JSON.stringify({ file_paths, ignore_in_autodj }),
    });
  },

  async getIgnoredTracks(): Promise<Array<{ title: string; artist: string }>> {
    return request('/api/tagger/ignored');
  },

  async retagTracks(file_paths: string[]): Promise<{ retagged: number; skipped: number; errors: string[] }> {
    return request('/api/tagger/retag', {
      method: 'POST',
      body: JSON.stringify({ file_paths }),
    });
  },

  async undoTags(file_paths: string[]): Promise<{ restored: number; skipped: number; errors: string[] }> {
    return request('/api/tagger/restore', {
      method: 'POST',
      body: JSON.stringify({ file_paths }),
    });
  },

  async mergeAlbums(
    target_album: string,
    target_albumartist: string,
    source_albums: Array<{ album: string; artist: string }>,
  ): Promise<{ merged: number; errors: string[] }> {
    return request('/api/tagger/merge-albums', {
      method: 'POST',
      body: JSON.stringify({ target_album, target_albumartist, source_albums }),
    });
  },

  async albumTrackOrder(artist: string, album: string): Promise<Array<{ title: string; rank: number }>> {
    const params = new URLSearchParams({ artist, album });
    return request(`/api/tagger/album-track-order?${params}`);
  },

  async reorderAlbum(
    album: string,
    albumartist: string,
    tracks: Array<{ title: string; track_number: number }>,
  ): Promise<{ updated: number; errors: string[] }> {
    return request('/api/tagger/reorder-album', {
      method: 'POST',
      body: JSON.stringify({ album, albumartist, tracks }),
    });
  },

  async getDiscover(limit = 20, fresh = false): Promise<DiscoverResult[]> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (fresh) params.append('fresh', 'true');
    return request(`/api/discover?${params}`);
  },

  async getDiscoverImages(tracks: Array<{artist: string; title: string}>): Promise<DiscoverResult[]> {
    return request('/api/discover/images', {
      method: 'POST',
      body: JSON.stringify(tracks),
    });
  },

  async getSettings(): Promise<Record<string, string>> {
    return request('/api/settings');
  },

  async putSettings(data: Record<string, string>): Promise<void> {
    return request('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async getArtistContext(name: string): Promise<ArtistContext> {
    return request(`/api/context/artist?name=${encodeURIComponent(name)}`);
  },

  async getAlbumContext(artist: string, album: string): Promise<AlbumContext> {
    return request(
      `/api/context/album?artist=${encodeURIComponent(artist)}&album=${encodeURIComponent(album)}`,
    );
  },

  async getUpdateStatus(): Promise<UpdateStatus> {
    return request('/api/update/status');
  },

  async getUpdateProgress(): Promise<UpdateProgress> {
    return request('/api/update/progress');
  },

  // Bypasses the shared request() helper: a rejected update (already in
  // progress, updater unreachable) is a normal 409/503 with a JSON body to
  // show the user, not an exception to throw.
  async applyUpdate(): Promise<ApplyUpdateResult> {
    const { token } = get(auth);
    const res = await fetch('/api/update/apply', {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    return res.json();
  },
};
