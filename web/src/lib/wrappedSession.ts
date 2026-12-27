import { get } from 'svelte/store';
import { api } from './api';
import { auth } from './auth';
import { subsonic, type Song } from './subsonic';
import { computeStats, previewSeed, yearCounts, type Counts, type Stats } from './wrapped';

export interface Wrapped {
  year: number;
  seed: number;
  stats: Stats;
}

const pending = new Map<string, Promise<Wrapped>>();

function playCounts(songs: Song[]): Counts {
  return Object.fromEntries(songs.filter((s) => s.playCount > 0).map((s) => [s.id, s.playCount]));
}

async function preview(username: string, year: number): Promise<Wrapped> {
  const songs = await subsonic.getAllSongs();
  return { year, seed: previewSeed(username, year), stats: computeStats(songs, playCounts(songs), year) };
}

async function snapshot(key: string, year: number): Promise<Wrapped> {
  const stored = localStorage.getItem(key);
  if (stored) return JSON.parse(stored);
  const songs = await subsonic.getAllSongs();
  const saved = await api.saveWrapped(year, playCounts(songs));
  const stats = computeStats(songs, yearCounts(saved.counts, saved.previous), year);
  const wrapped = { year, seed: saved.seed, stats };
  localStorage.setItem(key, JSON.stringify(wrapped));
  return wrapped;
}

export async function loadWrapped(now: Date, asPreview = false): Promise<Wrapped | null> {
  const { username, role } = get(auth);
  if (role === 'guest') return null;
  if (asPreview) return preview(username, now.getFullYear());
  if (now.getMonth() !== 0) return null;
  const year = now.getFullYear() - 1;
  const key = `omnimux_wrapped_${username}_${year}`;
  const running = pending.get(key) ?? snapshot(key, year).finally(() => pending.delete(key));
  pending.set(key, running);
  return running;
}
