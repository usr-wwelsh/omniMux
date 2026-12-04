import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/svelte';

const store = vi.hoisted(() => ({
  listTracks: vi.fn(),
  usedBytes: vi.fn(),
  clearAll: vi.fn(),
}));
vi.mock('#lib/offlineStore', () => store);

import OfflineStorage from './OfflineStorage.svelte';

beforeEach(() => {
  store.listTracks.mockReset().mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
  store.usedBytes.mockReset().mockResolvedValue(5 * 1024 * 1024);
  store.clearAll.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

describe('offline storage settings', () => {
  it('shows how much space saved tracks use', async () => {
    render(OfflineStorage);
    expect(await screen.findByText(/2 tracks/)).toBeTruthy();
    expect(screen.getByText(/5\.0 MB/)).toBeTruthy();
  });

  it('offers no removal when nothing is saved', async () => {
    store.listTracks.mockResolvedValue([]);
    store.usedBytes.mockResolvedValue(0);
    render(OfflineStorage);
    await screen.findByText(/Nothing saved/);
    expect(screen.queryByRole('button', { name: /Remove all/ })).toBeNull();
  });

  it('asks again before wiping everything', async () => {
    render(OfflineStorage);
    await fireEvent.click(await screen.findByRole('button', { name: 'Remove all' }));
    expect(store.clearAll).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Confirm remove' })).toBeTruthy();
  });

  it('clears the store once confirmed', async () => {
    render(OfflineStorage);
    await fireEvent.click(await screen.findByRole('button', { name: 'Remove all' }));
    store.listTracks.mockResolvedValue([]);
    store.usedBytes.mockResolvedValue(0);
    await fireEvent.click(screen.getByRole('button', { name: 'Confirm remove' }));
    await waitFor(() => expect(store.clearAll).toHaveBeenCalledOnce());
    expect(await screen.findByText(/Nothing saved/)).toBeTruthy();
  });

  it('backs out of the confirmation', async () => {
    render(OfflineStorage);
    await fireEvent.click(await screen.findByRole('button', { name: 'Remove all' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(screen.getByRole('button', { name: 'Remove all' })).toBeTruthy();
  });
});
