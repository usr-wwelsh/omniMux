import type { Art, Card } from './wrapped';
import { box, extrude, move, project, render, sphere, torus, turn, type Face, type Point } from './wrapped3d';

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1920;
export const SETTLED = 3;

const MARGIN = 80;
const TEXT_WIDTH = CARD_WIDTH - MARGIN * 2;
const TAU = Math.PI * 2;
const CX = CARD_WIDTH / 2;
const CY = 600;

type Ctx = CanvasRenderingContext2D;

interface Palette {
  bg: string;
  a: string;
  b: string;
  ink: string;
}

function palette(hue: number): Palette {
  return {
    bg: `hsl(${hue} 95% 58%)`,
    a: `hsl(${(hue + 150) % 360} 90% 52%)`,
    b: `hsl(${(hue + 215) % 360} 95% 68%)`,
    ink: `hsl(${(hue + 180) % 360} 60% 7%)`,
  };
}

function disc(ctx: Ctx, x: number, y: number, r: number, fill: string) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

function rays(ctx: Ctx, color: string, t: number) {
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = color;
  for (let i = 0; i < 12; i++) {
    const from = (i / 12) * TAU + t * 0.15;
    ctx.beginPath();
    ctx.moveTo(CX, CY);
    ctx.lineTo(CX + Math.cos(from) * 1600, CY + Math.sin(from) * 1600);
    ctx.lineTo(CX + Math.cos(from + 0.25) * 1600, CY + Math.sin(from + 0.25) * 1600);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function star(points: number, outer: number, inner: number): [number, number][] {
  return Array.from({ length: points * 2 }, (_, i) => {
    const angle = (i / (points * 2)) * TAU;
    const r = i % 2 ? inner : outer;
    return [Math.cos(angle) * r, Math.sin(angle) * r];
  });
}

function circle(r: number, sides = 48): [number, number][] {
  return Array.from({ length: sides }, (_, i) => [Math.cos((i / sides) * TAU) * r, Math.sin((i / sides) * TAU) * r]);
}

interface Ball {
  at: Point;
  r: number;
  color: string;
}

function balls(ctx: Ctx, p: Palette, items: Ball[], spin: number, tilt: number) {
  const view = { x: CX, y: CY, spin, tilt };
  [...items]
    .sort((a, b) => turn(b.at, spin, tilt)[2] - turn(a.at, spin, tilt)[2])
    .forEach((ball) => sphere(ctx, ball.at, ball.r, view, [p.bg, ball.color, p.ink]));
}

const ART: Record<Art, (ctx: Ctx, p: Palette, t: number) => void> = {
  cube(ctx, p, t) {
    const moons = Array.from({ length: 8 }, (_, i) => {
      const angle = (i / 8) * TAU + t * 0.9;
      return move(box([48, 48, 48], [p.b, p.a]), [Math.cos(angle) * 440, Math.sin(angle * 2) * 90, Math.sin(angle) * 440], t * 2 + i, t + i);
    });
    const core = move(box([220, 220, 220], [p.a, p.a, p.b]), [0, 0, 0], t * 0.9 + 0.9, 0.55 + Math.sin(t * 0.6) * 0.25);
    render(ctx, [...core, ...moons.flat()], { x: CX, y: CY, tilt: -0.3 }, p.ink, 6);
  },
  rings(ctx, p, t) {
    const gyro = [430, 320, 210].flatMap((r, i) =>
      move(torus(r, 34, i % 2 ? [p.b] : [p.a], 44, 8), [0, 0, 0], t * (0.6 + i * 0.35), t * (0.9 - i * 0.2) + i),
    );
    render(ctx, [...gyro, ...move(box([80, 80, 80], [p.ink, p.b]), [0, 0, 0], -t * 1.6, t)], { x: CX, y: CY }, p.ink);
  },
  bars(ctx, p, t) {
    const columns = Array.from({ length: 25 }, (_, i) => {
      const col = (i % 5) - 2;
      const row = Math.floor(i / 5) - 2;
      const h = 30 + Math.abs(Math.sin(t * 2.2 + col * 0.8 + row * 0.5)) * 190;
      return move(box([52, h, 52], [p.a, p.a, p.b, p.b]), [col * 130, 180 - h, row * 130]);
    });
    render(ctx, columns.flat(), { x: CX, y: CY + 60, spin: t * 0.45, tilt: -0.55 }, p.ink, 4);
  },
  starburst(ctx, p, t) {
    const big = move(extrude(star(12, 460, 290), 45, p.a, p.ink), [0, 0, 80], Math.sin(t * 0.8) * 0.7, Math.cos(t * 0.6) * 0.4, t * 0.4);
    const small = move(extrude(star(8, 250, 130), 40, p.b, p.ink), [0, 0, -140], Math.sin(t * 1.3) * 0.9, 0, -t * 0.8);
    render(ctx, big, { x: CX, y: CY }, p.ink, 5);
    render(ctx, small, { x: CX, y: CY }, p.ink, 5);
  },
  vinyl(ctx, p, t) {
    const tilt = -0.95 + Math.sin(t * 0.7) * 0.12;
    const record = extrude(circle(450), 22, p.ink, p.a);
    render(ctx, record, { x: CX, y: CY + 40, tilt, roll: t }, p.ink);
    for (let i = 0; i < 6; i++) {
      const r = 190 + i * 45;
      const arc: Face = { color: i % 2 ? p.a : p.b, points: [] };
      for (let j = 0; j <= 14; j++) arc.points.push([Math.cos(j * 0.16 + i) * r, Math.sin(j * 0.16 + i) * r, -26]);
      for (let j = 14; j >= 0; j--) arc.points.push([Math.cos(j * 0.16 + i) * (r - 12), Math.sin(j * 0.16 + i) * (r - 12), -26]);
      render(ctx, move([arc], [0, 0, 0], 0, 0, t * 1.5), { x: CX, y: CY + 40, tilt }, p.ink);
    }
    render(ctx, move(extrude(circle(140), 20, p.b, p.a), [0, 0, -45], 0, 0, t), { x: CX, y: CY + 40, tilt }, p.ink, 4);
  },
  blobs(ctx, p, t) {
    const items = Array.from({ length: 16 }, (_, i): Ball => {
      const angle = i * 2.4 + t * (0.5 + (i % 3) * 0.2);
      const reach = 170 + (i % 4) * 90;
      return {
        at: [Math.cos(angle) * reach, Math.sin(t * 1.2 + i) * 260, Math.sin(angle) * reach],
        r: 60 + (i % 5) * 22,
        color: i % 2 ? p.a : p.b,
      };
    });
    balls(ctx, p, items, t * 0.3, -0.25);
  },
  torus(ctx, p, t) {
    const donut = move(torus(310, 125, [p.a, p.a, p.b, p.b], 48, 16), [0, 0, 0], t * 0.8, t * 1.1, t * 0.3);
    render(ctx, donut, { x: CX, y: CY }, p.ink);
  },
  zigzag(ctx, p, t) {
    const at = (i: number, row: number): Point => [
      (i - 7) * 90,
      row * 130 + (i % 2 ? 55 : 0) + Math.sin(t * 2.5 + i * 0.5 + row) * 40,
      Math.sin(t * 2 + i * 0.6 + row) * 150,
    ];
    const lower = ([x, y, z]: Point): Point => [x, y + 62, z];
    const ribbons: Face[] = [];
    for (let row = -3; row <= 3; row++) {
      for (let i = 0; i < 14; i++) {
        const [a, b] = [at(i, row), at(i + 1, row)];
        ribbons.push({ color: row % 2 ? p.a : p.b, points: [a, b, lower(b), lower(a)] });
      }
    }
    render(ctx, ribbons, { x: CX, y: CY, spin: Math.sin(t * 0.6) * 0.6, tilt: -0.15 }, p.ink);
  },
  floor(ctx, p, t) {
    sphere(ctx, [0, -170 + Math.sin(t * 1.5) * 40, 0], 270, { x: CX, y: CY }, [p.bg, p.b, p.a]);
    const scroll = (t * 260) % 320;
    const tiles: Face[] = [];
    for (let row = 0; row < 14; row++) {
      for (let col = -8; col < 8; col++) {
        const z = row * 160 - 640 - scroll;
        const at = (c: number, near: number): Point => [c * 160, 260, near];
        tiles.push({ color: (row + col) % 2 ? p.a : p.ink, points: [at(col, z), at(col + 1, z), at(col + 1, z + 160), at(col, z + 160)] });
      }
    }
    render(ctx, tiles, { x: CX, y: CY + 90 }, p.ink);
    const cubes = [-1, 1].flatMap((side) =>
      move(box([70, 70, 70], [p.a, p.b]), [side * 370, -60 + Math.sin(t * 2 + side) * 70, 0], t * side, t * 0.7),
    );
    render(ctx, cubes, { x: CX, y: CY }, p.ink, 5);
  },
  confetti(ctx, p, t) {
    const pieces = Array.from({ length: 90 }, (_, i) => {
      const z = 1400 - ((i * 173 + t * 420) % 2100);
      const flake = box([42, 26, 5], [[p.a, p.b, p.ink][i % 3]]);
      return move(flake, [((i * 397) % 1300) - 650, ((i * 211 + t * 160) % 1300) - 650, z], t * 3 + i, t * 2 + i * 0.7, i);
    });
    render(ctx, pieces.flat(), { x: CX, y: CY }, p.ink);
  },
  orbit(ctx, p, t) {
    const tilt = -0.45;
    const view = { x: CX, y: CY, tilt };
    const moons = Array.from({ length: 14 }, (_, i): Ball => {
      const angle = (i / 14) * TAU + t * (i % 2 ? 0.9 : 0.6);
      const lane = 330 + (i % 3) * 85;
      return { at: [Math.cos(angle) * lane, ((i % 3) - 1) * 50, Math.sin(angle) * lane], r: 26 + (i % 4) * 9, color: i % 2 ? p.b : p.a };
    });
    const behind = (m: Ball) => turn(m.at, 0, tilt)[2] > 0;
    balls(ctx, p, moons.filter(behind), 0, tilt);
    sphere(ctx, [0, 0, 0], 210, view, [p.bg, p.a, p.ink]);
    const ring = move(torus(300, 16, [p.b], 56, 6), [0, 0, 0], 0, Math.PI / 2).filter((f) => turn(f.points[0], 0, tilt)[2] < 0);
    render(ctx, ring, view, p.ink);
    balls(ctx, p, moons.filter((m) => !behind(m)), 0, tilt);
  },
};

const SWAY_STRIPS = 48;

function coverCard(ctx: Ctx, cover: CanvasImageSource, p: Palette, t: number) {
  const { width, height } = cover as { width: number; height: number };
  const spin = Math.sin(t * 1.1) * 0.6;
  const view = { x: CX, y: CY + Math.sin(t * 1.7) * 18 };
  render(ctx, move(box([215, 215, 24], [p.ink, p.b]), [0, 0, 0], spin), view, p.ink, 4);
  const corner = (x: number, y: number) => project(turn([x, y, -25], spin), view);
  for (let i = 0; i < SWAY_STRIPS; i++) {
    const left = -200 + (i * 400) / SWAY_STRIPS;
    const [x0, top] = corner(left, -200);
    const [, bottom] = corner(left, 200);
    const [x1] = corner(left + 400 / SWAY_STRIPS, -200);
    ctx.drawImage(cover, (i * width) / SWAY_STRIPS, 0, width / SWAY_STRIPS, height, x0, top, x1 - x0 + 1, bottom - top);
  }
}

function font(size: number, weight = 900): string {
  return `${weight} ${size}px system-ui, sans-serif`;
}

function fit(ctx: Ctx, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let cut = text;
  while (cut && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
  return `${cut}…`;
}

function wrap(ctx: Ctx, text: string, max: number): string[] {
  const rows: string[] = [];
  for (const word of text.split(' ')) {
    const joined = rows.length ? `${rows[rows.length - 1]} ${word}` : word;
    if (rows.length && (ctx.measureText(joined).width <= TEXT_WIDTH || rows.length === max)) rows[rows.length - 1] = joined;
    else rows.push(word);
  }
  return rows.map((row) => fit(ctx, row, TEXT_WIDTH));
}

function ease(t: number, delay: number): number {
  const k = Math.min(Math.max((t - delay) / 0.6, 0), 1);
  return 1 - (1 - k) ** 3;
}

function countUp(card: Card, t: number): string {
  if (card.art === 'cube' || !/^\d[\d,]*$/.test(card.headline)) return card.headline;
  const total = Number(card.headline.replace(/,/g, ''));
  return Math.round(total * ease(t * 0.5, 0)).toLocaleString('en-US');
}

function enter(ctx: Ctx, t: number, delay: number, draw: () => void) {
  const k = ease(t, delay);
  ctx.save();
  ctx.globalAlpha = k;
  ctx.translate(0, (1 - k) * 80);
  draw();
  ctx.restore();
}

function headline(ctx: Ctx, text: string, color: string, shadow: string): number {
  let size = 190;
  ctx.font = font(size);
  while (size > 100 && ctx.measureText(text).width > TEXT_WIDTH) ctx.font = font((size -= 10));
  const rows = wrap(ctx, text, 2);
  rows.forEach((row, i) => {
    const y = (rows.length > 1 ? 1380 : 1420) + i * 110;
    ctx.fillStyle = shadow;
    for (let depth = 9; depth > 0; depth -= 3) ctx.fillText(row, MARGIN + depth, y + depth);
    ctx.fillStyle = color;
    ctx.fillText(row, MARGIN, y);
  });
  return rows.length > 1 ? 1575 : 1520;
}

export interface CardImages {
  cover?: CanvasImageSource;
  logo?: CanvasImageSource;
}

export function drawCard(ctx: Ctx, card: Card, t: number, { cover, logo }: CardImages = {}) {
  const p = palette(card.hue);
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  rays(ctx, p.b, t);

  ctx.lineJoin = 'round';
  ART[card.art](ctx, p, t);
  if (cover) coverCard(ctx, cover, p, t);

  ctx.fillStyle = p.ink;
  ctx.fillRect(0, 1140, CARD_WIDTH, CARD_HEIGHT - 1140);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  enter(ctx, t, 0, () => {
    ctx.fillStyle = p.bg;
    ctx.font = font(44, 800);
    ctx.fillText(fit(ctx, card.kicker.toUpperCase(), TEXT_WIDTH), MARGIN, 1240);
  });
  let top = 0;
  enter(ctx, t, 0.15, () => {
    top = headline(ctx, countUp(card, t), p.bg, p.a);
  });
  ctx.font = font(48, 700);
  const rows = card.lines.length === 1 ? wrap(ctx, card.lines[0], 3) : card.lines.map((line) => fit(ctx, line, TEXT_WIDTH));
  rows.forEach((row, i) =>
    enter(ctx, t, 0.35 + i * 0.12, () => {
      ctx.fillStyle = p.b;
      ctx.font = font(48, 700);
      ctx.fillText(row, MARGIN, top + i * 54);
    }),
  );
  ctx.fillStyle = p.bg;
  ctx.font = font(30, 700);
  if (logo) {
    disc(ctx, MARGIN + 44, 1860, 44, p.bg);
    ctx.drawImage(logo, MARGIN - 10, 1809, 108, 108);
    ctx.fillStyle = p.bg;
  }
  ctx.fillText('omniMux Wrapped', logo ? MARGIN + 108 : MARGIN, 1870);
}
