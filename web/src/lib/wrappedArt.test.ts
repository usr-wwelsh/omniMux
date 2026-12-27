import { describe, it, expect } from 'vitest';
import { drawCard } from './wrappedArt';
import { buildCards, computeStats } from './wrapped';

function fakeContext() {
  const text: string[] = [];
  const images: unknown[] = [];
  const shapes: string[] = [];
  const gradient = { addColorStop: () => {} };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (target, key: string) => {
      if (key in target) return target[key];
      if (key === 'measureText') return (s: string) => ({ width: s.length * 40 });
      if (key === 'drawImage') return (img: unknown) => images.push(img);
      if (key === 'lineTo' || key === 'arc') return (...args: number[]) => shapes.push(args.join());
      if (key === 'fillText') return (s: string) => text.push(s);
      if (key.startsWith('create')) return () => gradient;
      return () => {};
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, text, images, shapes };
}

const song = { id: 'a', title: 'So What', artist: 'Miles', artistId: 'x', album: 'Blue', albumId: 'y', duration: 60, playCount: 0 };
const cards = buildCards(computeStats([song], { a: 30 }, 2026), 2026, 9);

describe('wrapped card art', () => {
  it.each(cards.map((c) => [c.id, c] as const))('draws the %s card with its heading', (_, card) => {
    const { ctx, text } = fakeContext();

    drawCard(ctx, card, 1.5);

    expect(text).toContain(card.kicker.toUpperCase());
  });

  it('signs the card without showing the seed', () => {
    const { ctx, text } = fakeContext();

    drawCard(ctx, cards[0], 0);

    expect(text.at(-1)).toBe('omniMux Wrapped');
  });

  const shapesAt = (card: (typeof cards)[number], time: number) => {
    const { ctx, shapes } = fakeContext();
    drawCard(ctx, card, time);
    return shapes.join(';');
  };

  it.each(cards.map((c) => [c.id, c] as const))('keeps the %s artwork moving', (_, card) => {
    expect(shapesAt(card, 2)).not.toBe(shapesAt(card, 2.5));
  });

  it('counts numbers up as the card opens', () => {
    const shown = [0.3, 3].map((time) => {
      const { ctx, text } = fakeContext();
      drawCard(ctx, { ...cards[1], headline: '1,500' }, time);
      return text.includes('1,500');
    });

    expect(shown).toEqual([false, true]);
  });

  it('puts the logo on the card', () => {
    const { ctx, images } = fakeContext();
    const logo = {} as CanvasImageSource;

    drawCard(ctx, cards[0], 0, { logo });

    expect(images).toEqual([logo]);
  });

  it.each(['headline', 'punchline'])('wraps a long %s instead of cutting it off', (part) => {
    const { ctx, text } = fakeContext();
    const long = 'You remember when the lute went electric';
    const over = part === 'headline' ? { headline: long, lines: [] } : { lines: [long] };

    drawCard(ctx, { ...cards[0], ...over }, 0);

    expect(text.join(' ')).toContain(long);
  });

  it('shortens names too long for the card', () => {
    const { ctx, text } = fakeContext();

    drawCard(ctx, { ...cards[0], lines: ['x'.repeat(200)] }, 0);

    expect(text.some((s) => s.startsWith('xxx') && s.endsWith('…'))).toBe(true);
  });
});
