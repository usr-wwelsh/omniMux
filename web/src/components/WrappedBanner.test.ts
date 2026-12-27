import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/svelte';

const loadWrapped = vi.hoisted(() => vi.fn());
vi.mock('#lib/wrappedSession', () => ({ loadWrapped }));

import WrappedBanner from './WrappedBanner.svelte';

const january = new Date(2027, 0, 3);
const settle = () => new Promise((r) => setTimeout(r));

beforeEach(() => {
  localStorage.clear();
  loadWrapped.mockResolvedValue({ year: 2026, seed: 1, stats: { plays: 100 } });
});
afterEach(cleanup);

describe('wrapped banner', () => {
  it('links to the wrapped in early January', async () => {
    render(WrappedBanner, { now: january });
    await settle();
    expect(screen.getByRole('link', { name: /Your Wrapped is here/ }).getAttribute('href')).toBe('/wrapped');
  });

  it('is gone later in the month', async () => {
    render(WrappedBanner, { now: new Date(2027, 0, 20) });
    await settle();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('is hidden when there was barely any listening', async () => {
    loadWrapped.mockResolvedValue({ year: 2026, seed: 1, stats: { plays: 3 } });
    render(WrappedBanner, { now: january });
    await settle();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('stays dismissed', async () => {
    render(WrappedBanner, { now: january });
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    cleanup();

    render(WrappedBanner, { now: january });
    await settle();

    expect(screen.queryByRole('link')).toBeNull();
  });
});
