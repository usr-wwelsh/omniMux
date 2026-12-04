import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/svelte';
import { writable } from 'svelte/store';
import type { Song } from '#lib/subsonic';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('#lib/auth', () => ({ isGuest: writable(false) }));
vi.mock('#lib/stores/ui', () => ({
  addToPlaylistTarget: writable(null),
  playlistPickerTarget: writable(null),
}));
const playQueue = vi.fn();
vi.mock('#lib/stores/player', () => ({
  playQueue: (...a: unknown[]) => playQueue(...a),
  addSongToQueue: async () => {},
  formatTime: () => '1:00',
  currentTrack: writable(null),
  isPlaying: writable(false),
}));

import TrackList from './TrackList.svelte';

const song = (id: string): Song => ({
  id, title: `Song ${id}`, artist: 'A', artistId: 'ar', album: 'Al', albumId: 'al1',
  duration: 60, playCount: 0,
});
const songs = [song('a'), song('b')];

afterEach(() => {
  cleanup();
  playQueue.mockReset();
});

describe('TrackList offline selection', () => {
  it('shows no checkboxes by default', () => {
    render(TrackList, { songs });
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('shows a checkbox per track in selection mode', () => {
    render(TrackList, { songs, selectable: true, selected: new Set<string>(), onToggle: () => {} });
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
  });

  it('reflects which tracks are selected', () => {
    render(TrackList, { songs, selectable: true, selected: new Set(['b']), onToggle: () => {} });
    const [a, b] = screen.getAllByRole('checkbox') as HTMLInputElement[];
    expect([a.checked, b.checked]).toEqual([false, true]);
  });

  it('reports the toggled track', async () => {
    const onToggle = vi.fn();
    render(TrackList, { songs, selectable: true, selected: new Set<string>(), onToggle });
    await fireEvent.click(screen.getAllByRole('checkbox')[1]);
    expect(onToggle).toHaveBeenCalledWith('b');
  });

  it('does not start playback when a row is clicked in selection mode', async () => {
    const onToggle = vi.fn();
    render(TrackList, { songs, selectable: true, selected: new Set<string>(), onToggle });
    await fireEvent.click(screen.getByText('Song a'));
    expect(playQueue).not.toHaveBeenCalled();
    expect(onToggle).toHaveBeenCalledWith('a');
  });

  it('marks tracks that are already saved on the device', () => {
    render(TrackList, { songs, savedIds: new Set(['a']) });
    expect(screen.getAllByTitle('Available offline')).toHaveLength(1);
  });
});
