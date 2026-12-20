import { writable, get } from 'svelte/store';
import { browser } from '$app/env';
import { COLOR_KEYS, parseCustomTheme, themeStyle, type CustomTheme } from '../customTheme';

export type BuiltinTheme =
  | 'spotify' | 'light' | 'waybar' | 'win98' | 'bubblegum' | 'amber' | 'init-launcher'
  | 'midnight' | 'graphite' | 'ivory' | 'nordic' | 'obsidian';
export type Theme = BuiltinTheme | `custom:${string}`;

const DEFAULT: Theme = 'spotify';
const MAX_CUSTOM = 20;

function loadCustom(): CustomTheme[] {
  if (!browser) return [];
  try {
    const list = JSON.parse(localStorage.getItem('customThemes') ?? '[]') as unknown[];
    return list.flatMap((t) => {
      try {
        return [parseCustomTheme(JSON.stringify(t))];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

export const customThemes = writable<CustomTheme[]>(loadCustom());

export const theme = writable<Theme>(
  (browser ? (localStorage.getItem('theme') as Theme | null) : null) ?? DEFAULT,
);

function apply(t: Theme) {
  const root = document.documentElement;
  for (const k of COLOR_KEYS) root.style.removeProperty(`--${k}`);
  const custom = t.startsWith('custom:')
    ? get(customThemes).find((c) => c.id === t.slice(7))
    : undefined;
  if (custom) {
    for (const [k, v] of Object.entries(themeStyle(custom))) root.style.setProperty(k, v);
    root.setAttribute('data-theme', 'custom');
  } else {
    root.setAttribute('data-theme', t.startsWith('custom:') ? DEFAULT : t);
  }
}

if (browser) {
  theme.subscribe((t) => {
    localStorage.setItem('theme', t);
    apply(t);
  });
  customThemes.subscribe((list) => {
    localStorage.setItem(
      'customThemes',
      JSON.stringify(list.map(({ name, colors }) => ({ name, colors }))),
    );
    apply(get(theme));
  });
}

export function importCustomTheme(text: string): CustomTheme {
  const t = parseCustomTheme(text);
  const list = get(customThemes);
  if (!list.some((c) => c.id === t.id) && list.length >= MAX_CUSTOM) {
    throw new Error(`Limit of ${MAX_CUSTOM} custom themes`);
  }
  customThemes.set([...list.filter((c) => c.id !== t.id), t]);
  return t;
}

export function removeCustomTheme(id: string) {
  customThemes.update((l) => l.filter((c) => c.id !== id));
  if (get(theme) === `custom:${id}`) theme.set(DEFAULT);
}
