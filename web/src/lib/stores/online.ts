import { readable } from 'svelte/store';

export const online = readable(typeof navigator === 'undefined' ? true : navigator.onLine, (set) => {
  if (typeof window === 'undefined') return;
  const up = () => set(true);
  const down = () => set(false);
  set(navigator.onLine);
  window.addEventListener('online', up);
  window.addEventListener('offline', down);
  return () => {
    window.removeEventListener('online', up);
    window.removeEventListener('offline', down);
  };
});
