<script lang="ts">
  import { page } from '$app/state';
  import { goto } from '$app/navigation';
  import { coverArtUrl } from '#lib/subsonic';
  import { buildCards, type Card } from '#lib/wrapped';
  import { loadWrapped } from '#lib/wrappedSession';
  import { drawCard, CARD_WIDTH, CARD_HEIGHT, SETTLED, type CardImages } from '#lib/wrappedArt';
  import { saveImages } from '#lib/wrappedExport';

  let cards = $state.raw<Card[]>([]);
  let index = $state(0);
  let year = $state(0);
  let status = $state<'loading' | 'ready' | 'none' | 'error'>('loading');
  let saving = $state(false);
  let canvas = $state<HTMLCanvasElement | null>(null);

  const card = $derived(cards[index]);
  const covers = new Map<string, Promise<HTMLImageElement | undefined>>();

  function loadImage(src: string): Promise<HTMLImageElement | undefined> {
    return new Promise((done) => {
      const img = new Image();
      img.onload = () => done(img);
      img.onerror = () => done(undefined);
      img.src = src;
    });
  }

  const logo = loadImage('/logo.png');

  function cover(id?: string): Promise<HTMLImageElement | undefined> {
    if (!id) return Promise.resolve(undefined);
    const cached = covers.get(id);
    if (cached) return cached;
    const loading = coverArtUrl(id).then(loadImage);
    covers.set(id, loading);
    return loading;
  }

  async function imagesFor(target: Card): Promise<CardImages> {
    const [art, mark] = await Promise.all([cover(target.coverArt), logo]);
    return { cover: art, logo: mark };
  }

  $effect(() => {
    loadWrapped(new Date(), page.url.searchParams.has('preview'))
      .then((w) => {
        if (!w) return void (status = 'none');
        year = w.year;
        cards = buildCards(w.stats, w.year, w.seed);
        status = 'ready';
      })
      .catch(() => (status = 'error'));
  });

  $effect(() => {
    const ctx = canvas?.getContext('2d');
    const current = card;
    if (!ctx || !current) return;
    let images: CardImages = {};
    let frame = 0;
    const opened = performance.now();
    const draw = (ms: number) => {
      drawCard(ctx, current, Math.max(ms - opened, 0) / 1000, images);
      frame = requestAnimationFrame(draw);
    };
    draw(performance.now());
    imagesFor(current).then((loaded) => {
      images = loaded;
    });
    return () => cancelAnimationFrame(frame);
  });

  async function render(target: Card): Promise<File> {
    const sheet = document.createElement('canvas');
    sheet.width = CARD_WIDTH;
    sheet.height = CARD_HEIGHT;
    const images = await imagesFor(target);
    const ctx = sheet.getContext('2d');
    if (ctx) drawCard(ctx, target, SETTLED, images);
    const blob = await new Promise<Blob | null>((done) => sheet.toBlob(done, 'image/png'));
    if (!blob) throw new Error('Could not render image');
    return new File([blob], `omnimux-wrapped-${year}-${target.id}.png`, { type: 'image/png' });
  }

  async function save(targets: Card[]) {
    saving = true;
    try {
      const files: File[] = [];
      for (const target of targets) files.push(await render(target));
      await saveImages(files);
    } finally {
      saving = false;
    }
  }

  function step(by: number) {
    index = Math.min(Math.max(index + by, 0), cards.length - 1);
  }

  let tilt = $state({ x: 0, y: 0 });

  function lean(e: PointerEvent) {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    tilt = { x: (e.clientX - box.left) / box.width - 0.5, y: (e.clientY - box.top) / box.height - 0.5 };
  }

  $effect(() => {
    const keys: Record<string, () => void> = {
      ArrowRight: () => step(1),
      ArrowLeft: () => step(-1),
      Escape: () => void goto('/'),
    };
    const onKey = (e: KeyboardEvent) => {
      if (!keys[e.key]) return;
      e.preventDefault();
      e.stopPropagation();
      keys[e.key]();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
</script>

<div class="wrapped">
  <a class="close" href="/" aria-label="Close">✕</a>
  {#if status === 'ready' && card}
    <div class="progress">
      {#each cards as c, i (c.id)}
        <span class:done={i <= index}></span>
      {/each}
    </div>
    <div
      class="stage"
      role="presentation"
      onpointermove={lean}
      onpointerleave={() => (tilt = { x: 0, y: 0 })}
      style:--lean-x="{tilt.x * 18}deg"
      style:--lean-y="{tilt.y * -12}deg"
    >
      {#key card.id}
        <div class="art" role="img" aria-label={[card.kicker, card.headline, ...card.lines].join('. ')}>
          <canvas bind:this={canvas} width={CARD_WIDTH} height={CARD_HEIGHT}></canvas>
        </div>
      {/key}
      <button class="tap tap--back" onclick={() => step(-1)} aria-label="Previous"></button>
      <button class="tap tap--next" onclick={() => step(1)} aria-label="Next"></button>
    </div>
    <div class="actions">
      <button onclick={() => save([card])} disabled={saving}>Save this card</button>
      <button onclick={() => save(cards)} disabled={saving}>Save all</button>
    </div>
  {:else}
    <p>
      {#if status === 'loading'}
        Counting your questionable choices…
      {:else if status === 'none'}
        No Wrapped right now. Come back in January.
      {:else}
        Couldn't load your Wrapped. Try again when you're online.
      {/if}
    </p>
  {/if}
</div>

<style>
  .wrapped {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 12px;
    background: var(--black);
    color: var(--white);
  }

  .close {
    position: absolute;
    top: 16px;
    right: 16px;
    font-size: 20px;
  }

  .progress {
    display: flex;
    gap: 4px;
    width: min(100%, 420px);
    padding-right: 40px;
  }

  .progress span {
    flex: 1;
    height: 3px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--white) 25%, transparent);
  }

  .progress span.done {
    background: var(--white);
  }

  .stage {
    position: relative;
    flex: 1;
    min-height: 0;
    max-width: 100%;
    aspect-ratio: 9 / 16;
    perspective: 1200px;
  }

  .art {
    height: 100%;
    transform: rotateY(var(--lean-x)) rotateX(var(--lean-y));
    transition: transform 0.15s var(--ease);
    animation: flip-in 0.6s var(--ease);
  }

  @keyframes flip-in {
    from {
      transform: rotateY(75deg) scale(0.8);
      opacity: 0;
    }
  }

  canvas {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .tap {
    position: absolute;
    top: 0;
    bottom: 0;
    border: none;
    background: transparent;
    cursor: pointer;
  }

  .tap--back {
    left: 0;
    width: 30%;
  }

  .tap--next {
    right: 0;
    width: 70%;
  }

  .actions {
    display: flex;
    gap: 8px;
  }

  .actions button {
    padding: 10px 20px;
    border: none;
    border-radius: 999px;
    background: var(--white);
    color: var(--black);
    font-weight: 700;
    cursor: pointer;
  }

  .actions button:disabled {
    opacity: 0.5;
  }
</style>
