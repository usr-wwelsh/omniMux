import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/svelte';

const h = vi.hoisted(() => ({
  logout: vi.fn(),
  goto: vi.fn(),
}));

vi.mock('$app/navigation', () => ({ goto: h.goto }));
vi.mock('#lib/auth', async () => {
  const { writable } = await import('svelte/store');
  return {
    logout: h.logout,
    login: () => {},
    isGuest: writable(false),
    auth: writable({ authenticated: true, token: 't', username: 'will', role: 'admin' }),
  };
});
vi.mock('#lib/api', () => ({
  api: {
    guestStatus: async () => ({ enabled: false }),
    getUpdateStatus: async () => ({ available: false }),
    getKnownDevices: async () => [],
  },
}));

import Page from './+page.svelte';
import { isGuest } from '#lib/auth';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  (isGuest as unknown as { set(v: boolean): void }).set(false);
});

describe('settings account', () => {
  it('shows who is signed in', () => {
    render(Page);
    expect(screen.getByText('will')).toBeTruthy();
  });

  it('signs out and returns to the login page', async () => {
    render(Page);
    await fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(h.logout).toHaveBeenCalledOnce();
    expect(h.goto).toHaveBeenCalledWith('/login');
  });

  it('lets a guest sign out too', async () => {
    (isGuest as unknown as { set(v: boolean): void }).set(true);
    render(Page);
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });
});
