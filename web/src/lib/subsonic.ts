import { get } from 'svelte/store';
import { auth } from './auth';
import { coverOverridesReady, coverVersion } from './covers';
import { limit } from './limit';

// All Subsonic traffic is proxied through the omniMux API, which injects the
// Navidrome credentials server-side. The browser only carries the JWT — no
// usernames, passwords, or salted tokens ever appear in a URL.
const LIBRARY_BASE = '/api/library';
const playlistSlot = limit(6);

async function withRetry<T>(
  fn: () => Promise<T>,
  retries = 3,
  delaysMs = [500, 1000, 2000],
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      return await fn();
    } catch (e) {
      lastError = e;
      if (attempt < retries - 1) {
        await new Promise((resolve) => setTimeout(resolve, delaysMs[attempt]));
      }
    }
  }
  throw lastError;
}

// Shape of the wire payload as Navidrome sends it. Everything is optional
// because the Subsonic spec lets a server omit any field it has no value for —
// the map* helpers below are what turn this into our own strict types.
interface RawAlbum {
  id: string;
  name: string;
  artist: string;
  artistId: string;
  coverArt?: string;
  songCount?: number;
  year?: number;
  genre?: string;
  genres?: { name: string }[];
  song?: RawSong[];
}

interface RawSong {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  album: string;
  albumId: string;
  coverArt?: string;
  duration?: number;
  size?: number;
  track?: number;
  year?: number;
  genre?: string;
  bpm?: number;
  path?: string;
  playCount?: number;
  played?: string;
  created?: string;
}

interface RawArtist {
  id: string;
  name: string;
  albumCount?: number;
  coverArt?: string;
  album?: RawAlbum[];
}

interface RawPlaylist {
  id: string;
  name: string;
  songCount?: number;
  duration?: number;
  coverArt?: string;
  created?: string;
  changed?: string;
  entry?: RawSong[];
}

interface SubsonicResponse {
  status?: string;
  error?: { message?: string };
  artists?: { index?: { artist?: RawArtist[] }[] };
  artist?: RawArtist;
  album?: RawAlbum;
  albumList2?: { album?: RawAlbum[] };
  randomSongs?: { song?: RawSong[] };
  searchResult3?: { artist?: RawArtist[]; album?: RawAlbum[]; song?: RawSong[] };
  playlists?: { playlist?: RawPlaylist[] };
  playlist?: RawPlaylist;
}

function subsonicGet(endpoint: string, extra: Record<string, string | string[]> = {}): Promise<SubsonicResponse> {
  const send = () => withRetry(async () => {
    const { token } = get(auth);
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(extra)) {
      if (Array.isArray(value)) {
        for (const v of value) params.append(key, v);
      } else {
        params.append(key, value);
      }
    }
    const res = await fetch(`${LIBRARY_BASE}/rest/${endpoint}?${params.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const data = await res.json();
    const sr: SubsonicResponse | undefined = data['subsonic-response'];
    if (sr?.status !== 'ok') {
      throw new Error(sr?.error?.message || 'Subsonic API error');
    }
    return sr;
  });
  return endpoint === 'getPlaylist.view' ? playlistSlot(send) : send();
}

// Media URLs are credential-free relative paths; the proxy authenticates the
// request via the httpOnly token cookie set at login.
export async function streamUrl(id: string): Promise<string> {
  return `${LIBRARY_BASE}/stream/${encodeURIComponent(id)}`;
}

export async function coverArtUrl(id: string, size = 800): Promise<string> {
  await coverOverridesReady();
  return `${LIBRARY_BASE}/cover/${encodeURIComponent(id)}?size=${size}&ov=${coverVersion()}`;
}

export async function fetchItunesArtwork(artist: string, album: string): Promise<string | null> {
  try {
    const query = encodeURIComponent(`${artist} ${album}`);
    const res = await fetch(`https://itunes.apple.com/search?term=${query}&entity=album&limit=5`);
    if (!res.ok) return null;
    const data: { results?: { artworkUrl100?: string }[] } = await res.json();
    const artwork = data.results?.[0]?.artworkUrl100;
    if (!artwork) return null;
    // Replace 100x100bb with 3000x3000bb for maximum quality
    return artwork.replace('100x100bb', '3000x3000bb');
  } catch {
    return null;
  }
}

export interface Playlist {
  id: string;
  name: string;
  songCount: number;
  duration: number;
  coverArt?: string;
  createdAt?: string;
  changedAt?: string;
}

export interface Artist {
  id: string;
  name: string;
  albumCount: number;
  coverArt?: string;
}

export interface Album {
  id: string;
  name: string;
  artist: string;
  artistId: string;
  coverArt?: string;
  songCount: number;
  year?: number;
  genre?: string;
  genres?: string[];
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  album: string;
  albumId: string;
  coverArt?: string;
  duration: number;
  size?: number;
  track?: number;
  year?: number;
  genre?: string;
  bpm?: number;
  path?: string;
  playCount: number;
  played?: string;
  created?: string;
}

export const SEARCH_SONG_PAGE_SIZE = 20;

function mapAlbum(al: RawAlbum): Album {
  return {
    id: al.id, name: al.name, artist: al.artist, artistId: al.artistId,
    coverArt: al.coverArt, songCount: al.songCount || 0, year: al.year, genre: al.genre,
    genres: al.genres?.length ? al.genres.map((g) => g.name) : al.genre ? [al.genre] : [],
  };
}

function mapSong(s: RawSong): Song {
  return {
    id: s.id, title: s.title, artist: s.artist, artistId: s.artistId,
    album: s.album, albumId: s.albumId, coverArt: s.coverArt,
    duration: s.duration || 0, size: s.size, track: s.track, year: s.year, genre: s.genre,
    bpm: s.bpm || undefined, path: s.path,
    playCount: s.playCount || 0, played: s.played, created: s.created,
  };
}

// A response that omits the entity we asked for is a server-side failure, not a
// field we can shrug off — surface it as an error rather than a stray TypeError.
function required<T>(value: T | undefined, what: string): T {
  if (!value) throw new Error(`Subsonic response missing ${what}`);
  return value;
}

function mapArtist(a: RawArtist): Artist {
  return { id: a.id, name: a.name, albumCount: a.albumCount || 0, coverArt: a.coverArt };
}

function mapPlaylist(p: RawPlaylist): Playlist {
  return {
    id: p.id, name: p.name, songCount: p.songCount || 0,
    duration: p.duration || 0, coverArt: p.coverArt,
    createdAt: p.created, changedAt: p.changed,
  };
}

// Every playlist's song list, fetched once and cached briefly. Backs both the
// song -> playlists membership lookup and playlist track search.
let _contentsCache: Map<string, Song[]> | null = null;
let _contentsCacheAt = 0;
const CONTENTS_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

let _membershipCache: Map<string, Playlist[]> | null = null;
let _membershipCacheAt = 0;
const MEMBERSHIP_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

export const subsonic = {
  async ping(): Promise<boolean> {
    try {
      await subsonicGet('ping.view');
      return true;
    } catch {
      return false;
    }
  },

  async getArtists(): Promise<Artist[]> {
    const data = await subsonicGet('getArtists.view');
    const index = data.artists?.index || [];
    const artists: Artist[] = [];
    for (const group of index) {
      for (const a of group.artist || []) {
        artists.push(mapArtist(a));
      }
    }
    return artists;
  },

  async getArtist(id: string): Promise<{ artist: Artist; albums: Album[] }> {
    const data = await subsonicGet('getArtist.view', { id });
    const a = required(data.artist, 'artist');
    return {
      artist: mapArtist(a),
      albums: (a.album || []).map(mapAlbum),
    };
  },

  async getAlbum(id: string): Promise<{ album: Album; songs: Song[] }> {
    const data = await subsonicGet('getAlbum.view', { id });
    const al = required(data.album, 'album');
    return {
      album: mapAlbum(al),
      songs: (al.song || []).map(mapSong),
    };
  },

  async searchArtistAlbums(artistName: string): Promise<Album[]> {
    const data = await subsonicGet('search3.view', { query: artistName, artistCount: '0', albumCount: '500', songCount: '0' });
    const sr = data.searchResult3 || {};
    const name = artistName.toLowerCase();
    return (sr.album || [])
      .filter((al) => al.artist?.toLowerCase() === name)
      .map(mapAlbum);
  },

  async search(query: string): Promise<{ artists: Artist[]; albums: Album[]; songs: Song[] }> {
    const data = await subsonicGet('search3.view', { query, artistCount: '15', albumCount: '10', songCount: SEARCH_SONG_PAGE_SIZE.toString() });
    const sr = data.searchResult3 || {};
    return {
      artists: (sr.artist || []).map(mapArtist),
      albums: (sr.album || []).map(mapAlbum),
      songs: (sr.song || []).map(mapSong),
    };
  },

  // Paginated continuation of search()'s song results, for "Show more" in the UI.
  async searchMoreSongs(query: string, offset: number): Promise<Song[]> {
    const data = await subsonicGet('search3.view', {
      query, artistCount: '0', albumCount: '0',
      songCount: SEARCH_SONG_PAGE_SIZE.toString(), songOffset: offset.toString(),
    });
    const sr = data.searchResult3 || {};
    return (sr.song || []).map(mapSong);
  },

  // Navidrome owns the play-history ordering, so ask it directly rather than
  // sorting on fields the Subsonic response may not carry.
  async getAlbumsByType(type: 'newest' | 'recent' | 'frequent' | 'random', count = 500): Promise<Album[]> {
    const data = await subsonicGet('getAlbumList2.view', { type, size: count.toString() });
    return (data.albumList2?.album || []).map(mapAlbum);
  },

  async getRecentAlbums(count = 20): Promise<Album[]> {
    return this.getAlbumsByType('newest', count);
  },

  async getRandomAlbums(count = 12): Promise<Album[]> {
    return this.getAlbumsByType('random', count);
  },

  async getAllAlbums(): Promise<Album[]> {
    const albums: Album[] = [];
    const size = 500;
    let offset = 0;
    while (true) {
      const data = await subsonicGet('getAlbumList2.view', { type: 'alphabeticalByName', size: size.toString(), offset: offset.toString() });
      const batch = (data.albumList2?.album || []).map(mapAlbum);
      if (batch.length === 0) break;
      albums.push(...batch);
      offset += size;
    }
    return albums;
  },

  async getAllSongs(): Promise<Song[]> {
    const songs: Song[] = [];
    const size = 500;
    while (true) {
      const data = await subsonicGet('search3.view', {
        query: '', artistCount: '0', albumCount: '0',
        songCount: size.toString(), songOffset: songs.length.toString(),
      });
      const batch = (data.searchResult3?.song || []).map(mapSong);
      songs.push(...batch);
      if (batch.length < size) return songs;
    }
  },

  async getRandomSongs(count = 20): Promise<Song[]> {
    const data = await subsonicGet('getRandomSongs.view', { size: count.toString() });
    return (data.randomSongs?.song || []).map(mapSong);
  },

  // Records a play in Navidrome's local DB. submission=false → "now playing",
  // submission=true → counts the play (increments playCount / sets last-played).
  async scrobble(id: string, submission: boolean): Promise<void> {
    await subsonicGet('scrobble.view', {
      id,
      submission: submission ? 'true' : 'false',
      time: Date.now().toString(),
    });
  },

  async getRecentlyPlayed(count = 20): Promise<Album[]> {
    return this.getAlbumsByType('recent', count);
  },

  async getMostPlayed(count = 20): Promise<Album[]> {
    return this.getAlbumsByType('frequent', count);
  },

  async getPlaylists(): Promise<Playlist[]> {
    const data = await subsonicGet('getPlaylists.view');
    return (data.playlists?.playlist || []).map(mapPlaylist);
  },

  async getPlaylistCoverArts(id: string, count = 4): Promise<string[]> {
    const data = await subsonicGet('getPlaylist.view', { id });
    return (data.playlist?.entry || [])
      .slice(0, count)
      .map((s) => s.coverArt)
      .filter((art): art is string => Boolean(art));
  },

  async getPlaylist(id: string): Promise<{ playlist: Playlist; songs: Song[] }> {
    const data = await subsonicGet('getPlaylist.view', { id });
    const p = required(data.playlist, 'playlist');
    return {
      playlist: mapPlaylist(p),
      songs: (p.entry || []).map(mapSong),
    };
  },

  // Every playlist's songs, keyed by playlist id. Used for both membership
  // lookup and searching playlists by track title/artist.
  async getPlaylistContents(): Promise<Map<string, Song[]>> {
    const now = Date.now();
    if (_contentsCache && now - _contentsCacheAt < CONTENTS_CACHE_TTL) {
      return _contentsCache;
    }
    const playlists = await this.getPlaylists();
    const results = await Promise.allSettled(
      playlists.filter((p) => p.songCount > 0).map((p) => this.getPlaylist(p.id)),
    );
    const map = new Map<string, Song[]>();
    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      map.set(r.value.playlist.id, r.value.songs);
    }
    _contentsCache = map;
    _contentsCacheAt = now;
    return map;
  },

  // Which playlists each song belongs to, keyed by song id.
  async getPlaylistMembership(): Promise<Map<string, Playlist[]>> {
    const now = Date.now();
    if (_membershipCache && now - _membershipCacheAt < MEMBERSHIP_CACHE_TTL) {
      return _membershipCache;
    }
    const [playlists, contents] = await Promise.all([this.getPlaylists(), this.getPlaylistContents()]);
    const byId = new Map(playlists.map((p) => [p.id, p]));
    const map = new Map<string, Playlist[]>();
    for (const [playlistId, songs] of contents) {
      const playlist = byId.get(playlistId);
      if (!playlist) continue;
      for (const s of songs) {
        const list = map.get(s.id);
        if (list) list.push(playlist); else map.set(s.id, [playlist]);
      }
    }
    _membershipCache = map;
    _membershipCacheAt = now;
    return map;
  },

  async createPlaylist(name: string, songIds: string[] = []): Promise<Playlist> {
    const params: Record<string, string | string[]> = { name };
    if (songIds.length > 0) params.songId = songIds;
    const data = await subsonicGet('createPlaylist.view', params);
    return mapPlaylist(required(data.playlist, 'playlist'));
  },

  async renamePlaylist(id: string, name: string): Promise<void> {
    await subsonicGet('updatePlaylist.view', { playlistId: id, name });
  },

  async deletePlaylist(id: string): Promise<void> {
    await subsonicGet('deletePlaylist.view', { id });
  },

  // Subsonic's updatePlaylist doesn't dedupe songIdToAdd, so filter out songs
  // already in the playlist ourselves to keep re-adds a no-op.
  async addSongsToPlaylist(id: string, songIds: string[]): Promise<void> {
    if (songIds.length === 0) return;
    const { songs: existingSongs } = await this.getPlaylist(id);
    const existing = new Set(existingSongs.map((s) => s.id));
    const toAdd = songIds.filter((sid) => !existing.has(sid));
    if (toAdd.length === 0) return;
    await subsonicGet('updatePlaylist.view', { playlistId: id, songIdToAdd: toAdd });
  },

  async removeSongsFromPlaylist(id: string, indexes: number[]): Promise<void> {
    if (indexes.length === 0) return;
    await subsonicGet('updatePlaylist.view', { playlistId: id, songIndexToRemove: indexes.map(String) });
  },
};
