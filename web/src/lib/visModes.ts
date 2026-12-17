export type VisMode = 'off' | 'pan' | 'milkdrop';

const CURRENT = new Set<VisMode>(['off', 'pan', 'milkdrop']);

const RETIRED = new Set([
  'pulse', 'warp', 'ripple', 'tunnel', 'fractal', 'kaleidoscope', 'droste',
  'vortex', 'glitch', 'crystal', 'aurora', 'plasma', 'sphere', 'beatcut',
]);

export function normalizeVisMode(raw: unknown): VisMode {
  if (typeof raw !== 'string') return 'pan';
  if (CURRENT.has(raw as VisMode)) return raw as VisMode;
  if (RETIRED.has(raw)) return 'milkdrop';
  return 'pan';
}

export function pickNextPreset(names: string[], current: string | null, rand: () => number): string | null {
  if (names.length === 0) return null;
  const pool = names.length > 1 ? names.filter((n) => n !== current) : names;
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
}

export function unwrapDefault<T>(mod: unknown, member: string): T {
  let cur: unknown = mod;
  for (let depth = 0; depth < 3 && cur && (typeof cur === 'object' || typeof cur === 'function'); depth++) {
    if (member in cur) return cur as T;
    cur = (cur as { default?: unknown }).default;
  }
  throw new Error(`module does not export ${member}`);
}
