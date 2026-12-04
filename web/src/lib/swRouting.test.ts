import { describe, it, expect } from 'vitest';
import { routeRequest } from './swRouting';

const ORIGIN = 'https://omnimux.example';
const precached = new Set(['/_app/immutable/app.abc.js', '/favicon.ico', '/index.html']);

function route(path: string, opts: { method?: string; mode?: string; origin?: string } = {}) {
  return routeRequest(
    { method: opts.method ?? 'GET', mode: opts.mode ?? 'no-cors', url: (opts.origin ?? ORIGIN) + path },
    ORIGIN,
    precached,
  );
}

describe('service worker routing', () => {
  it('serves a precached asset from the cache', () => {
    expect(route('/_app/immutable/app.abc.js')).toBe('asset');
  });

  it('answers page navigations with the app shell', () => {
    expect(route('/library/album/42', { mode: 'navigate' })).toBe('shell');
  });

  it('answers the root navigation with the app shell', () => {
    expect(route('/', { mode: 'navigate' })).toBe('shell');
  });

  it('never intercepts API traffic', () => {
    expect(route('/api/library/stream/t1')).toBe('network');
  });

  it('never intercepts an API path even when it is a navigation', () => {
    expect(route('/api/auth/login', { mode: 'navigate' })).toBe('network');
  });

  it('never intercepts writes', () => {
    expect(route('/_app/immutable/app.abc.js', { method: 'POST' })).toBe('network');
  });

  it('never intercepts other origins', () => {
    expect(route('/_app/immutable/app.abc.js', { origin: 'https://evil.example' })).toBe('network');
  });

  it('lets an uncached same-origin asset go to the network', () => {
    expect(route('/something-else.png')).toBe('network');
  });

  it('keeps range requests for audio away from the cache', () => {
    expect(route('/api/library/stream/t1', { mode: 'no-cors' })).toBe('network');
  });
});
