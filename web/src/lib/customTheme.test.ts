import { describe, it, expect } from 'vitest';
import { COLOR_KEYS, parseCustomTheme, exportCustomTheme, themeStyle } from './customTheme';

const colors = Object.fromEntries(COLOR_KEYS.map((k) => [k, '#112233']));
const valid = JSON.stringify({ name: 'Mine', colors });

describe('parseCustomTheme', () => {
  it('accepts a complete theme', () => {
    const t = parseCustomTheme(valid);
    expect(t).toMatchObject({ name: 'Mine', id: 'mine' });
  });

  it('rejects malformed json', () => {
    expect(() => parseCustomTheme('{nope')).toThrow(/json/i);
  });

  it('rejects a missing color', () => {
    const { accent: _a, ...rest } = colors;
    expect(() => parseCustomTheme(JSON.stringify({ name: 'x', colors: rest }))).toThrow(/accent/);
  });

  it('rejects values that are not hex colors', () => {
    const bad = { ...colors, accent: 'red; background:url(//evil)' };
    expect(() => parseCustomTheme(JSON.stringify({ name: 'x', colors: bad }))).toThrow(/accent/);
  });

  it('ignores unknown color keys', () => {
    const t = parseCustomTheme(JSON.stringify({ name: 'x', colors: { ...colors, 'sidebar-width': '#fff' } }));
    expect(Object.keys(t.colors)).toEqual([...COLOR_KEYS]);
  });

  it('rejects empty or overlong names', () => {
    expect(() => parseCustomTheme(JSON.stringify({ name: '  ', colors }))).toThrow(/name/);
    expect(() => parseCustomTheme(JSON.stringify({ name: 'x'.repeat(41), colors }))).toThrow(/name/);
  });

  it('derives a safe id from the name', () => {
    expect(parseCustomTheme(JSON.stringify({ name: 'My Théme! 2', colors })).id).toBe('my-th-me-2');
  });

  it('rejects input larger than 8kB', () => {
    expect(() => parseCustomTheme(' '.repeat(9000) + valid)).toThrow(/large/i);
  });
});

describe('exportCustomTheme', () => {
  it('round-trips through parse', () => {
    const t = parseCustomTheme(valid);
    expect(parseCustomTheme(exportCustomTheme(t))).toEqual(t);
  });
});

describe('themeStyle', () => {
  it('maps colors to css custom properties', () => {
    const t = parseCustomTheme(valid);
    expect(themeStyle(t)['--bg-primary']).toBe('#112233');
    expect(Object.keys(themeStyle(t))).toHaveLength(COLOR_KEYS.length);
  });
});
