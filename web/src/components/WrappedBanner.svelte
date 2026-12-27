<script lang="ts">
  import { bannerOpen } from '#lib/wrapped';
  import { loadWrapped } from '#lib/wrappedSession';

  const MIN_PLAYS = 20;

  let { now = new Date() }: { now?: Date } = $props();

  let year = $state<number | null>(null);

  const dismissKey = (y: number) => `omnimux_wrapped_dismissed_${y}`;

  $effect(() => {
    if (!bannerOpen(now)) return;
    loadWrapped(now)
      .then((w) => {
        if (w && w.stats.plays >= MIN_PLAYS && !localStorage.getItem(dismissKey(w.year))) year = w.year;
      })
      .catch(() => {});
  });

  function dismiss() {
    localStorage.setItem(dismissKey(year!), '1');
    year = null;
  }
</script>

{#if year}
  <div class="wrapped-banner">
    <a href="/wrapped">
      <strong>Your Wrapped is here!</strong>
      <span>See what {year} did to you →</span>
    </a>
    <button onclick={dismiss} aria-label="Dismiss">✕</button>
  </div>
{/if}

<style>
  .wrapped-banner {
    display: flex;
    align-items: center;
    margin-bottom: 32px;
    border-radius: var(--radius-md);
    background: linear-gradient(110deg, var(--brand-claude), var(--brand-qwen), var(--brand-kimi), var(--brand-gemini));
    background-size: 300% 100%;
    animation: drift 8s ease-in-out infinite alternate;
    color: var(--white);
  }

  a {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 20px;
  }

  strong {
    font-size: 24px;
    font-weight: 900;
    letter-spacing: -0.02em;
  }

  button {
    align-self: flex-start;
    background: none;
    border: none;
    color: inherit;
    padding: 12px;
    cursor: pointer;
  }

  @keyframes drift {
    to {
      background-position: 100% 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .wrapped-banner {
      animation: none;
    }
  }
</style>
