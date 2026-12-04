import type { Song } from './subsonic';
import { hasTrack, saveTrack } from './offlineStore';

export interface DownloadDeps {
  has: (id: string) => Promise<boolean>;
  save: (song: Song) => Promise<void>;
}

export interface DownloadResult {
  saved: number;
  skipped: number;
  failed: Song[];
  quotaExceeded?: boolean;
}

interface Options {
  signal?: AbortSignal;
  onProgress?: (p: { done: number; total: number }) => void;
}

const defaultDeps: DownloadDeps = { has: hasTrack, save: (s) => saveTrack(s) };

export function bytesToDownload(songs: Song[], savedIds: Set<string>): number {
  return songs.reduce((sum, s) => (savedIds.has(s.id) ? sum : sum + (s.size ?? 0)), 0);
}

export async function downloadTracks(
  songs: Song[],
  deps: DownloadDeps = defaultDeps,
  { signal, onProgress }: Options = {},
): Promise<DownloadResult> {
  const result: DownloadResult = { saved: 0, skipped: 0, failed: [] };
  let done = 0;
  for (const song of songs) {
    if (signal?.aborted) break;
    if (await deps.has(song.id)) {
      result.skipped++;
    } else {
      try {
        await deps.save(song);
        result.saved++;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'QuotaExceededError') {
          result.quotaExceeded = true;
          break;
        }
        result.failed.push(song);
      }
    }
    onProgress?.({ done: ++done, total: songs.length });
  }
  return result;
}
