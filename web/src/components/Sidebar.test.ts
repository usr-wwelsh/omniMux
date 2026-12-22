import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/svelte';
import type { Writable } from 'svelte/store';

const storage = vi.hoisted(() => {
  const data = new Map<string, string>();
  const impl = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
  vi.stubGlobal('localStorage', impl);
  return impl;
});

vi.mock('$app/state', () => ({ page: { url: new URL('http://x/') } }));
vi.mock('$app/navigation', () => ({ goto: () => {} }));
const guest = vi.hoisted(() => ({ store: null as unknown as Writable<boolean> }));
vi.mock('#lib/auth', async () => {
  const { writable } = await import('svelte/store');
  guest.store = writable(false);
  return { logout: () => {}, isGuest: guest.store };
});

import Sidebar from './Sidebar.svelte';
import { sidebarCollapsed } from '#lib/stores/ui';

beforeEach(() => {
  sidebarCollapsed.set(false);
  guest.store.set(false);
});
afterEach(cleanup);

describe('sidebar collapse', () => {
  it('starts expanded', () => {
    render(Sidebar);
    expect(screen.getByRole('navigation').classList.contains('collapsed')).toBe(false);
  });

  it('collapses when the toggle is pressed', async () => {
    render(Sidebar);
    await fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(screen.getByRole('navigation').classList.contains('collapsed')).toBe(true);
  });

  it('expands again from the collapsed state', async () => {
    sidebarCollapsed.set(true);
    render(Sidebar);
    await fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    expect(screen.getByRole('navigation').classList.contains('collapsed')).toBe(false);
  });

  it('keeps nav items reachable by name while collapsed', () => {
    sidebarCollapsed.set(true);
    render(Sidebar);
    expect(screen.getByRole('link', { name: 'Library' }).getAttribute('title')).toBe('Library');
  });

  it('remembers the choice across reloads', async () => {
    render(Sidebar);
    await fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(storage.getItem('omnimux_sidebar_collapsed')).toBe('true');
  });
});

describe('sidebar account actions', () => {
  it('does not offer sign out', () => {
    render(Sidebar);
    expect(screen.queryByRole('button', { name: /sign out/i })).toBeNull();
  });
});

describe('sidebar grouping', () => {
  it('files Library under Collection', () => {
    render(Sidebar);
    const group = screen.getByRole('group', { name: 'Collection' });
    expect(group.contains(screen.getByRole('link', { name: 'Library' }))).toBe(true);
  });

  it('files Search under Browse', () => {
    render(Sidebar);
    const group = screen.getByRole('group', { name: 'Browse' });
    expect(group.contains(screen.getByRole('link', { name: 'Search' }))).toBe(true);
  });

  it('files Downloads under Manage', () => {
    render(Sidebar);
    const group = screen.getByRole('group', { name: 'Manage' });
    expect(group.contains(screen.getByRole('link', { name: 'Downloads' }))).toBe(true);
  });

  it('omits the Manage group for guests', () => {
    guest.store.set(true);
    render(Sidebar);
    expect(screen.queryByRole('group', { name: 'Manage' })).toBeNull();
  });
});

describe('sidebar active state', () => {
  it('marks the current page for assistive tech', () => {
    render(Sidebar);
    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBe('page');
  });

  it('leaves other links unmarked', () => {
    render(Sidebar);
    expect(screen.getByRole('link', { name: 'Library' }).getAttribute('aria-current')).toBeNull();
  });
});
