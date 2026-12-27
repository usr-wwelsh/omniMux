export type Point = [number, number, number];

export interface Face {
  points: Point[];
  color: string;
}

export interface View {
  x: number;
  y: number;
  spin?: number;
  tilt?: number;
  roll?: number;
}

const TAU = Math.PI * 2;
const CAMERA = 1500;

export function turn([x, y, z]: Point, spin = 0, tilt = 0, roll = 0): Point {
  const x0 = x * Math.cos(roll) - y * Math.sin(roll);
  const y0 = x * Math.sin(roll) + y * Math.cos(roll);
  const x1 = x0 * Math.cos(spin) - z * Math.sin(spin);
  const z1 = x0 * Math.sin(spin) + z * Math.cos(spin);
  return [x1, y0 * Math.cos(tilt) - z1 * Math.sin(tilt), y0 * Math.sin(tilt) + z1 * Math.cos(tilt)];
}

export function project([x, y, z]: Point, view: View): [number, number, number] {
  const scale = CAMERA / Math.max(CAMERA + z, 200);
  return [view.x + x * scale, view.y + y * scale, scale];
}

export function move(faces: Face[], [dx, dy, dz]: Point, spin = 0, tilt = 0, roll = 0): Face[] {
  return faces.map((f) => ({
    color: f.color,
    points: f.points.map((p) => {
      const [x, y, z] = turn(p, spin, tilt, roll);
      return [x + dx, y + dy, z + dz];
    }),
  }));
}

function shade([a, b, c]: Point[]): number {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const length = Math.hypot(...n) || 1;
  const lit = Math.abs(n[0] * -0.4 + n[1] * -0.55 + n[2] * -0.73) / length;
  return Math.min(Math.max(1 - lit, 0), 1) * 0.6;
}

export function render(ctx: CanvasRenderingContext2D, faces: Face[], view: View, ink: string, outline = 0) {
  const turned = faces.map((f) => {
    const points = f.points.map((p) => turn(p, view.spin, view.tilt, view.roll));
    return { color: f.color, points, depth: points.reduce((sum, p) => sum + p[2], 0) / points.length };
  });
  turned.sort((a, b) => b.depth - a.depth);
  for (const face of turned) {
    ctx.beginPath();
    face.points.forEach((p, i) => {
      const [x, y] = project(p, view);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = face.color;
    ctx.fill();
    ctx.lineWidth = outline || 1.5;
    ctx.strokeStyle = outline ? ink : face.color;
    ctx.stroke();
    ctx.globalAlpha = shade(face.points);
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

export function box([w, h, d]: Point, colors: string[]): Face[] {
  const corner = (i: number): Point => [i & 1 ? w : -w, i & 2 ? h : -h, i & 4 ? d : -d];
  const sides = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]];
  return sides.map((side, i) => ({ points: side.map(corner), color: colors[i % colors.length] }));
}

export function torus(radius: number, tube: number, colors: string[], around = 40, across = 10): Face[] {
  const at = (i: number, j: number): Point => {
    const u = (i / around) * TAU;
    const v = (j / across) * TAU;
    const r = radius + tube * Math.cos(v);
    return [r * Math.cos(u), r * Math.sin(u), tube * Math.sin(v)];
  };
  return Array.from({ length: around * across }, (_, n) => {
    const i = Math.floor(n / across);
    const j = n % across;
    return { points: [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], color: colors[i % colors.length] };
  });
}

export function extrude(outline: [number, number][], depth: number, front: string, side: string): Face[] {
  const lid = (z: number): Face => ({ points: outline.map(([x, y]) => [x, y, z]), color: front });
  const walls = outline.map(([x, y], i): Face => {
    const [nx, ny] = outline[(i + 1) % outline.length];
    return { points: [[x, y, -depth], [nx, ny, -depth], [nx, ny, depth], [x, y, depth]], color: side };
  });
  return [lid(-depth), lid(depth), ...walls];
}

export function sphere(ctx: CanvasRenderingContext2D, center: Point, radius: number, view: View, [light, base, ink]: string[]) {
  const [x, y, scale] = project(turn(center, view.spin, view.tilt, view.roll), view);
  const r = Math.max(radius * scale, 1);
  const glow = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
  glow.addColorStop(0, light);
  glow.addColorStop(0.45, base);
  glow.addColorStop(1, ink);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = glow;
  ctx.fill();
}
