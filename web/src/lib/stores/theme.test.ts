import { describe, it, expect, vi, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import { COLOR_KEYS } from '../customTheme';

vi.mock('$app/env', () => ({ browser: true }));

const colors = Object.fromEntries(COLOR_KEYS.map((k) => [k, '#abcdef']));
const mine = JSON.stringify({ name: 'Mine', colors });

async function fresh() {
  vi.resetModules();
  return import('./theme');
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-theme');
});

describe('custom themes', () => {
  it('applies a selected custom theme as css variables', async () => {
    const m = await fresh();
    m.importCustomTheme(mine);
    m.theme.set('custom:mine');
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#abcdef');
    expect(document.documentElement.getAttribute('data-theme')).toBe('custom');
  });

  it('clears custom variables when switching to a built-in theme', async () => {
    const m = await fresh();
    m.importCustomTheme(mine);
    m.theme.set('custom:mine');
    m.theme.set('light');
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('falls back to the default when the custom theme is unknown', async () => {
    const m = await fresh();
    m.theme.set('custom:ghost');
    expect(document.documentElement.getAttribute('data-theme')).toBe('spotify');
  });

  it('persists imported themes across reloads', async () => {
    let m = await fresh();
    m.importCustomTheme(mine);
    m = await fresh();
    expect(get(m.customThemes).map((t) => t.id)).toEqual(['mine']);
  });

  it('removing the active custom theme reverts to the default', async () => {
    const m = await fresh();
    m.importCustomTheme(mine);
    m.theme.set('custom:mine');
    m.removeCustomTheme('mine');
    expect(get(m.theme)).toBe('spotify');
  });

  it('drops corrupt stored themes instead of crashing', async () => {
    localStorage.setItem('customThemes', '[{"id":"x"}]');
    const m = await fresh();
    expect(get(m.customThemes)).toEqual([]);
  });
});
