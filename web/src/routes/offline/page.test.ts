import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/svelte';
import { writable } from 'svelte/store';

const store = vi.hoisted(() => ({
  listTracks: vi.fn(),
  deleteTrack: vi.fn(),
  offlineMedia: vi.fn(),
  usedBytes: vi.fn(),
}));
vi.mock('#lib/offlineStore', () => store);
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('#lib/auth', () => ({ isGuest: writable(false) }));
vi.mock('#lib/stores/ui', () => ({
  addToPlaylistTarget: writable(null),
  playlistPickerTarget: writable(null),
}));
vi.mock('#lib/stores/player', () => ({
  playQueue: vi.fn(),
  addSongToQueue: async () => {},
  formatTime: () => '1:00',
  currentTrack: writable(null),
  isPlaying: writable(false),
}));

import Page from './+page.svelte';

const track = (id: string) => ({
  id, title: `Song ${id}`, artist: 'Miles', artistId: 'ar1', album: 'Kind of Blue', albumId: 'al1',
  duration: 100, track: 1, audioBytes: 10, coverBytes: 0, savedAt: 1,
});

beforeEach(() => {
  store.listTracks.mockReset().mockResolvedValue([track('a'), track('b')]);
  store.deleteTrack.mockReset().mockResolvedValue(undefined);
  store.offlineMedia.mockReset().mockResolvedValue(null);
  store.usedBytes.mockReset().mockResolvedValue(20);
});
afterEach(cleanup);

async function openRemove() {
  render(Page);
  await fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
}

describe('removing an album from the offline page', () => {
  it('deletes nothing when Remove is pressed', async () => {
    await openRemove();
    expect(store.deleteTrack).not.toHaveBeenCalled();
  });

  it('names the album whose local copy is about to be deleted', async () => {
    await openRemove();
    expect(screen.getByRole('dialog').textContent).toContain('Kind of Blue');
  });

  it('keeps everything when the dialog is dismissed', async () => {
    await openRemove();
    await fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(store.deleteTrack).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('deletes every track of the album once confirmed', async () => {
    await openRemove();
    await fireEvent.click(screen.getByRole('button', { name: 'Delete local copy' }));
    await waitFor(() => expect(store.deleteTrack).toHaveBeenCalledTimes(2));
  });
});
