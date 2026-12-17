import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { get, writable } from 'svelte/store';

const server: Record<string, string> = {};
const putSettings = vi.fn(async (data: Record<string, string>) => { Object.assign(server, data); });
const getSettings = vi.fn(async () => ({ ...server }));

vi.mock('../api', () => ({ api: { getSettings: () => getSettings(), putSettings: (d: Record<string, string>) => putSettings(d) } }));
vi.mock('./autodj', () => ({
  crossfadeDuration: writable(4),
  beatmatchEnabled: writable(true),
  bpmTolerance: writable(10),
  visCycleInterval: writable('track'),
  ambientIdleMinutes: writable(0),
  djPersonality: writable('balanced'),
  visCyclingPaused: writable(false),
}));
vi.mock('./visualizer', async () => ({ visMode: writable('pan') }));
vi.mock('./theme', () => ({ theme: writable('dark') }));

import { initSettingsSync, resetSettingsSync, pullSettings } from './settingsSync';
import { visMode } from './visualizer';

beforeEach(async () => {
  vi.useFakeTimers();
  for (const k of Object.keys(server)) delete server[k];
  server['omnimux-vis-mode'] = 'pan';
  putSettings.mockClear();
  getSettings.mockClear();
  visMode.set('pan');
  resetSettingsSync();
  await initSettingsSync();
  await vi.advanceTimersByTimeAsync(600);
  putSettings.mockClear();
});

afterEach(() => {
  resetSettingsSync();
  vi.useRealTimers();
});

describe('settings poll vs local changes', () => {
  it('keeps a mode the user just picked when a poll lands before the push', async () => {
    visMode.set('milkdrop');
    await pullSettings();
    expect(get(visMode)).toBe('milkdrop');
    await vi.advanceTimersByTimeAsync(600);
    expect(server['omnimux-vis-mode']).toBe('milkdrop');
  });

  it('keeps the pick when a poll fetched the old value before the click and resolves after it', async () => {
    let release!: () => void;
    getSettings.mockImplementationOnce(async () => {
      const snapshot = { ...server };
      await new Promise<void>((r) => (release = r));
      return snapshot;
    });
    const pending = pullSettings();
    visMode.set('milkdrop');
    release();
    await pending;
    expect(get(visMode)).toBe('milkdrop');
  });

  it('still pushes a pick made while a poll was in flight', async () => {
    let release!: () => void;
    getSettings.mockImplementationOnce(async () => {
      const snapshot = { ...server };
      await new Promise<void>((r) => (release = r));
      return snapshot;
    });
    const pending = pullSettings();
    visMode.set('milkdrop');
    release();
    await pending;
    await vi.advanceTimersByTimeAsync(600);
    expect(server['omnimux-vis-mode']).toBe('milkdrop');
  });

  it('still applies a change made from another device', async () => {
    server['omnimux-vis-mode'] = 'off';
    await pullSettings();
    expect(get(visMode)).toBe('off');
  });

  it('does not push back a value it only pulled', async () => {
    server['omnimux-vis-mode'] = 'off';
    await pullSettings();
    await vi.advanceTimersByTimeAsync(600);
    expect(putSettings).not.toHaveBeenCalled();
  });

  it('picks up remote changes again after its own push has landed', async () => {
    visMode.set('milkdrop');
    await vi.advanceTimersByTimeAsync(600);
    server['omnimux-vis-mode'] = 'off';
    await pullSettings();
    expect(get(visMode)).toBe('off');
  });
});
