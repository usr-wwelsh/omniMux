export type SwRoute = 'asset' | 'shell' | 'network';

interface RequestLike {
  method: string;
  mode: string;
  url: string;
}

export function routeRequest(req: RequestLike, origin: string, precached: Set<string>): SwRoute {
  if (req.method !== 'GET') return 'network';
  const url = new URL(req.url);
  if (url.origin !== origin) return 'network';
  if (url.pathname.startsWith('/api/')) return 'network';
  if (req.mode === 'navigate') return 'shell';
  return precached.has(url.pathname) ? 'asset' : 'network';
}
