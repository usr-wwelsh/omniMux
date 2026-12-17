import { get } from 'svelte/store';
import { api } from '../api';
import { crossfadeDuration, beatmatchEnabled, bpmTolerance, visCycleInterval, ambientIdleMinutes, djPersonality, visCyclingPaused } from './autodj';
import { visMode } from './visualizer';
import { normalizeVisMode } from '../visModes';
import { theme } from './theme';

let _loading = false;
let _pushTimer: ReturnType<typeof setTimeout> | null = null;
let _initialized = false;
let _dirty = false;
let _lastServer: Record<string, string> = {};
const POLLED_KEYS = ['omnimux-vis-mode', 'omnimux-vis-cycling-paused'] as const;

function schedulePush() {
  if (_loading) return;
  _dirty = true;
  if (_pushTimer) clearTimeout(_pushTimer);
  _pushTimer = setTimeout(async () => {
    const data: Record<string, string> = {
      'omnimux-cf-dur': String(get(crossfadeDuration)),
      'omnimux-cf-beat': String(get(beatmatchEnabled)),
      'omnimux-bpm-tol': String(get(bpmTolerance)),
      'omnimux-vis-cycle': String(get(visCycleInterval)),
      'omnimux-ambient': String(get(ambientIdleMinutes)),
      'omnimux-vis-mode': String(get(visMode)),
      'omnimux-vis-cycling-paused': String(get(visCyclingPaused)),
      'omnimux-dj-personality': String(get(djPersonality)),
      'theme': String(get(theme)),
    };
    try {
      await api.putSettings(data);
      for (const k of POLLED_KEYS) _lastServer[k] = data[k];
    } catch {} finally {
      _dirty = false;
    }
  }, 500);
}

export async function initSettingsSync() {
  if (_initialized) return;
  _initialized = true;

  // Subscribe to all settings stores so changes push to server
  crossfadeDuration.subscribe(() => schedulePush());
  beatmatchEnabled.subscribe(() => schedulePush());
  bpmTolerance.subscribe(() => schedulePush());
  visCycleInterval.subscribe(() => schedulePush());
  ambientIdleMinutes.subscribe(() => schedulePush());
  visMode.subscribe(() => schedulePush());
  visCyclingPaused.subscribe(() => schedulePush());
  djPersonality.subscribe(() => schedulePush());
  theme.subscribe(() => schedulePush());

  // Load server settings and apply them (server wins over localStorage)
  _loading = true;
  try {
    const data = await api.getSettings();
    for (const k of POLLED_KEYS) if (k in data) _lastServer[k] = data[k];
    if ('omnimux-cf-dur' in data) crossfadeDuration.set(Number(data['omnimux-cf-dur']));
    if ('omnimux-cf-beat' in data) beatmatchEnabled.set(data['omnimux-cf-beat'] === 'true');
    if ('omnimux-bpm-tol' in data) bpmTolerance.set(Number(data['omnimux-bpm-tol']));
    if ('omnimux-vis-cycle' in data) visCycleInterval.set(data['omnimux-vis-cycle'] as Parameters<typeof visCycleInterval.set>[0]);
    if ('omnimux-ambient' in data) ambientIdleMinutes.set(Number(data['omnimux-ambient']));
    if ('omnimux-vis-mode' in data) visMode.set(normalizeVisMode(data['omnimux-vis-mode']));
    if ('omnimux-vis-cycling-paused' in data) visCyclingPaused.set(data['omnimux-vis-cycling-paused'] === 'true');
    if ('omnimux-dj-personality' in data) djPersonality.set(data['omnimux-dj-personality'] as Parameters<typeof djPersonality.set>[0]);
    if ('theme' in data) theme.set(data['theme'] as Parameters<typeof theme.set>[0]);
  } catch {}
  _loading = false;
}

// Continuous polling for settings changes (for phone→TV remote control)
let _settingsPollTimer: ReturnType<typeof setInterval> | null = null;

export async function pullSettings() {
  if (_dirty) return;
  let data: Record<string, string>;
  try {
    data = await api.getSettings();
  } catch { return; }
  if (_dirty) return;
  const changed = (k: (typeof POLLED_KEYS)[number]) => k in data && data[k] !== _lastServer[k];
  _loading = true;
  try {
    if (changed('omnimux-vis-mode')) visMode.set(normalizeVisMode(data['omnimux-vis-mode']));
    if (changed('omnimux-vis-cycling-paused')) visCyclingPaused.set(data['omnimux-vis-cycling-paused'] === 'true');
    for (const k of POLLED_KEYS) if (k in data) _lastServer[k] = data[k];
  } finally { _loading = false; }
}

export function startSettingsPoll() {
  if (_settingsPollTimer) return;
  _settingsPollTimer = setInterval(pullSettings, 2000);
}

export function stopSettingsPoll() {
  if (_settingsPollTimer) { clearInterval(_settingsPollTimer); _settingsPollTimer = null; }
}

export function resetSettingsSync() {
  _initialized = false;
  _dirty = false;
  _lastServer = {};
  if (_pushTimer) { clearTimeout(_pushTimer); _pushTimer = null; }
  stopSettingsPoll();
}
