declare module 'butterchurn' {
  const butterchurn: {
    createVisualizer(
      ctx: AudioContext,
      canvas: HTMLCanvasElement,
      opts: { width: number; height: number },
    ): {
      connectAudio(node: AudioNode): void;
      disconnectAudio(node: AudioNode): void;
      loadPreset(preset: unknown, blendSeconds: number): void;
      setRendererSize(width: number, height: number): void;
      render(): void;
    };
  };
  export default butterchurn;
}

declare module 'butterchurn-presets' {
  const presets: { getPresets(): Record<string, unknown> };
  export default presets;
}
