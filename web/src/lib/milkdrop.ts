import { pickNextPreset, unwrapDefault } from './visModes';

interface ButterchurnVisualizer {
  connectAudio(node: AudioNode): void;
  disconnectAudio(node: AudioNode): void;
  loadPreset(preset: unknown, blendSeconds: number): void;
  setRendererSize(width: number, height: number): void;
  render(): void;
}

export interface Milkdrop {
  next(): void;
  resize(width: number, height: number): void;
  destroy(): void;
}

const BLEND_SECONDS = 2.7;

export async function startMilkdrop(
  canvas: HTMLCanvasElement,
  ctx: AudioContext,
  tap: AudioNode,
): Promise<Milkdrop> {
  const [bcMod, packMod] = await Promise.all([
    import('butterchurn'),
    import('butterchurn-presets'),
  ]);
  const butterchurn = unwrapDefault<typeof bcMod.default>(bcMod, 'createVisualizer');
  const presetPack = unwrapDefault<typeof packMod.default>(packMod, 'getPresets');
  const presets = presetPack.getPresets();
  const names = Object.keys(presets);
  const viz: ButterchurnVisualizer = butterchurn.createVisualizer(ctx, canvas, {
    width: canvas.width,
    height: canvas.height,
  });
  viz.connectAudio(tap);

  let current: string | null = null;
  function next() {
    const name = pickNextPreset(names, current, Math.random);
    if (!name) return;
    viz.loadPreset(presets[name], current === null ? 0 : BLEND_SECONDS);
    current = name;
  }
  next();

  let raf = requestAnimationFrame(function frame() {
    viz.render();
    raf = requestAnimationFrame(frame);
  });

  return {
    next,
    resize: (w, h) => viz.setRendererSize(w, h),
    destroy() {
      cancelAnimationFrame(raf);
      viz.disconnectAudio(tap);
    },
  };
}
