import type { Song } from './subsonic';
import type { OfflineTrack } from './offlineStore';

export interface OfflineAlbum {
  albumId: string;
  album: string;
  artist: string;
  coverArt?: string;
  bytes: number;
  tracks: OfflineTrack[];
}

export function toSong(t: OfflineTrack): Song {
  return {
    id: t.id, title: t.title, artist: t.artist, artistId: t.artistId,
    album: t.album, albumId: t.albumId, coverArt: t.coverArt,
    duration: t.duration, track: t.track, year: t.year, bpm: t.bpm,
    size: t.audioBytes, playCount: 0,
  };
}

const byTrackNumber = (a: OfflineTrack, b: OfflineTrack) =>
  (a.track ?? Infinity) - (b.track ?? Infinity) || a.title.localeCompare(b.title);

export function groupByAlbum(tracks: OfflineTrack[]): OfflineAlbum[] {
  const albums = new Map<string, OfflineAlbum>();
  for (const t of tracks) {
    const g = albums.get(t.albumId) ?? {
      albumId: t.albumId, album: t.album, artist: t.artist, coverArt: t.coverArt, bytes: 0, tracks: [],
    };
    g.tracks.push(t);
    g.bytes += t.audioBytes + t.coverBytes;
    albums.set(t.albumId, g);
  }
  return [...albums.values()]
    .map((g) => ({ ...g, tracks: g.tracks.sort(byTrackNumber) }))
    .sort((a, b) => a.album.localeCompare(b.album));
}
