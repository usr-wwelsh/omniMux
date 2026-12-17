import { describe, it, expect } from 'vitest';
import { normalizeVisMode, pickNextPreset, unwrapDefault } from './visModes';

describe('normalizeVisMode', () => {
  it('keeps the modes that still exist', () => {
    expect(normalizeVisMode('off')).toBe('off');
    expect(normalizeVisMode('pan')).toBe('pan');
    expect(normalizeVisMode('milkdrop')).toBe('milkdrop');
  });

  it('maps every retired visualizer to milkdrop', () => {
    for (const old of ['pulse', 'warp', 'ripple', 'tunnel', 'fractal', 'kaleidoscope', 'droste', 'vortex', 'glitch', 'crystal', 'aurora', 'plasma', 'sphere', 'beatcut']) {
      expect(normalizeVisMode(old)).toBe('milkdrop');
    }
  });

  it('falls back to pan for missing or unknown values', () => {
    expect(normalizeVisMode(null)).toBe('pan');
    expect(normalizeVisMode(undefined)).toBe('pan');
    expect(normalizeVisMode('<script>')).toBe('pan');
    expect(normalizeVisMode(42)).toBe('pan');
  });
});

describe('pickNextPreset', () => {
  it('never repeats the current preset when there is a choice', () => {
    const names = ['a', 'b', 'c'];
    for (let i = 0; i < 50; i++) {
      expect(pickNextPreset(names, 'b', Math.random)).not.toBe('b');
    }
  });

  it('uses the injected random source', () => {
    expect(pickNextPreset(['a', 'b', 'c'], null, () => 0)).toBe('a');
    expect(pickNextPreset(['a', 'b', 'c'], null, () => 0.99)).toBe('c');
  });

  it('returns the only preset even if it is current', () => {
    expect(pickNextPreset(['a'], 'a', Math.random)).toBe('a');
  });

  it('returns null when there are no presets', () => {
    expect(pickNextPreset([], null, Math.random)).toBeNull();
  });
});

describe('unwrapDefault', () => {
  const api = { createVisualizer: () => 1 };

  it('returns the default export when it already has the member', () => {
    expect(unwrapDefault({ default: api }, 'createVisualizer')).toBe(api);
  });

  it('unwraps a double-wrapped CommonJS default', () => {
    expect(unwrapDefault({ default: { default: api, __esModule: true } }, 'createVisualizer')).toBe(api);
  });

  it('accepts a module whose members are on the namespace itself', () => {
    expect(unwrapDefault(api, 'createVisualizer')).toBe(api);
  });

  it('finds a static member on a class nested two levels down', () => {
    class Butterchurn { static createVisualizer() { return 1; } }
    const mod = { default: { default: Butterchurn, __esModule: true } };
    expect(unwrapDefault(mod, 'createVisualizer')).toBe(Butterchurn);
  });

  it('throws when the member is nowhere to be found', () => {
    expect(() => unwrapDefault({ default: {} }, 'createVisualizer')).toThrow(/createVisualizer/);
  });
});
