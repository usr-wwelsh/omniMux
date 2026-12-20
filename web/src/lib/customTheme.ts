export const COLOR_KEYS = [
  'bg-primary', 'bg-secondary', 'bg-elevated', 'bg-highlight',
  'text-primary', 'text-secondary', 'text-subdued',
  'accent', 'accent-hover', 'danger', 'border',
] as const;

export type ColorKey = (typeof COLOR_KEYS)[number];

export interface CustomTheme {
  id: string;
  name: string;
  colors: Record<ColorKey, string>;
}

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const MAX_BYTES = 8192;
const MAX_NAME = 40;

export function parseCustomTheme(text: string): CustomTheme {
  if (text.length > MAX_BYTES) throw new Error('Theme file too large');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Invalid JSON');
  }
  if (typeof raw !== 'object' || raw === null) throw new Error('Theme must be an object');
  const { name, colors } = raw as { name?: unknown; colors?: unknown };
  if (typeof name !== 'string' || !name.trim() || name.trim().length > MAX_NAME) {
    throw new Error(`Invalid name (1-${MAX_NAME} characters)`);
  }
  if (typeof colors !== 'object' || colors === null) throw new Error('Missing colors');
  const out = {} as Record<ColorKey, string>;
  for (const key of COLOR_KEYS) {
    const v = (colors as Record<string, unknown>)[key];
    if (typeof v !== 'string' || !HEX.test(v)) throw new Error(`Invalid or missing color: ${key}`);
    out[key] = v;
  }
  const id = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!id) throw new Error('Invalid name (1-40 characters)');
  return { id, name: name.trim(), colors: out };
}

export function exportCustomTheme(t: CustomTheme): string {
  return JSON.stringify({ name: t.name, colors: t.colors }, null, 2);
}

export function themeStyle(t: CustomTheme): Record<string, string> {
  return Object.fromEntries(COLOR_KEYS.map((k) => [`--${k}`, t.colors[k]]));
}
