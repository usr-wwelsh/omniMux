import { describe, it, expect, vi, beforeEach } from 'vitest';
import { get } from 'svelte/store';

function setNavigatorOnline(value: boolean) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => value });
}

async function freshStore() {
  vi.resetModules();
  return (await import('./online')).online;
}

beforeEach(() => setNavigatorOnline(true));

describe('online store', () => {
  it('starts from the browser connectivity state', async () => {
    setNavigatorOnline(false);
    const online = await freshStore();
    expect(get(online)).toBe(false);
  });

  it('flips to offline when the browser reports it', async () => {
    const online = await freshStore();
    const seen: boolean[] = [];
    const stop = online.subscribe((v) => seen.push(v));
    setNavigatorOnline(false);
    window.dispatchEvent(new Event('offline'));
    stop();
    expect(seen).toEqual([true, false]);
  });

  it('flips back when the connection returns', async () => {
    setNavigatorOnline(false);
    const online = await freshStore();
    const seen: boolean[] = [];
    const stop = online.subscribe((v) => seen.push(v));
    setNavigatorOnline(true);
    window.dispatchEvent(new Event('online'));
    stop();
    expect(seen).toEqual([false, true]);
  });
});
