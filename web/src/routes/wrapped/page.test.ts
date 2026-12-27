import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/svelte';
import { computeStats } from '#lib/wrapped';

const loadWrapped = vi.hoisted(() => vi.fn());
const saveImages = vi.hoisted(() => vi.fn());
vi.mock('#lib/wrappedSession', () => ({ loadWrapped }));
vi.mock('#lib/wrappedExport', () => ({ saveImages }));
vi.mock('#lib/subsonic', () => ({ coverArtUrl: async () => '' }));
vi.mock('$app/state', () => ({ page: { url: new URL('http://test/wrapped') } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

import Wrapped from './+page.svelte';

const settle = () => new Promise((r) => setTimeout(r));
const card = () => screen.getByRole('img').getAttribute('aria-label');

beforeEach(() => {
  vi.clearAllMocks();
  HTMLCanvasElement.prototype.getContext = () => null;
  vi.stubGlobal('Image', class {
    onload = () => {};
    set src(_: string) {
      queueMicrotask(() => this.onload());
    }
  });
  HTMLCanvasElement.prototype.toBlob = (done) => done(new Blob(['png']));
  loadWrapped.mockResolvedValue({ year: 2026, seed: 1, stats: computeStats([], {}, 2026) });
});
afterEach(cleanup);

describe('wrapped story', () => {
  it('steps through the cards', async () => {
    render(Wrapped);
    await settle();
    const first = card();

    await fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect([first?.startsWith('omniMux Wrapped'), card()?.startsWith('Minutes listened')]).toEqual([true, true]);
  });

  it('saves the card on screen as its own image', async () => {
    render(Wrapped);
    await settle();

    await fireEvent.click(screen.getByRole('button', { name: 'Save this card' }));
    await settle();

    expect(saveImages.mock.calls[0][0].map((f: File) => f.name)).toEqual(['omnimux-wrapped-2026-intro.png']);
  });

  it('saves a separate image for every card', async () => {
    render(Wrapped);
    await settle();

    await fireEvent.click(screen.getByRole('button', { name: 'Save all' }));
    await settle();

    expect(new Set(saveImages.mock.calls[0][0].map((f: File) => f.name)).size).toBe(11);
  });

  it('says so when there is no wrapped to show', async () => {
    loadWrapped.mockResolvedValue(null);
    render(Wrapped);
    await settle();
    expect(screen.getByText(/No Wrapped right now/)).toBeTruthy();
  });
});
