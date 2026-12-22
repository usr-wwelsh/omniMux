<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';
  import { isGuest } from '#lib/auth';
  import { sidebarCollapsed } from '#lib/stores/ui';

  const path = $derived(page.url.pathname);
  const isActive = (href: string, exact: boolean) =>
    exact ? path === href : path === href || path.startsWith(href + '/');
</script>

{#snippet iconHome()}<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>{/snippet}
{#snippet iconSearch()}<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>{/snippet}
{#snippet iconDiscover()}<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>{/snippet}
{#snippet iconLibrary()}<path d="M5 4v16M10 4v16M14.5 5.5l4.5 14.5"/>{/snippet}
{#snippet iconPlaylists()}<path d="M4 6h12M4 11h12M4 16h7"/><circle cx="17" cy="17" r="2.5"/><path d="M19.5 17V8l2 .5"/>{/snippet}
{#snippet iconOffline()}<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>{/snippet}
{#snippet iconTagger()}<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1"/>{/snippet}
{#snippet iconDownloads()}<path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 20h14"/>{/snippet}
{#snippet iconSettings()}<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>{/snippet}

{#snippet item(href: string, label: string, exact: boolean, icon: Snippet)}
  <a
    {href}
    class="nav-item"
    class:active={isActive(href, exact)}
    aria-current={isActive(href, exact) ? 'page' : undefined}
    title={label}
  >
    <svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true">{@render icon()}</svg>
    <span>{label}</span>
  </a>
{/snippet}

<nav class="sidebar" class:collapsed={$sidebarCollapsed}>
  <div class="sidebar-logo">
    <img src="/logo.png" alt="omniMux" class="logo-img" />
    <span class="logo-text">omniMux</span>
  </div>

  <div class="sidebar-nav">
    <div class="nav-group" role="group" aria-label="Browse">
      <div class="group-label" aria-hidden="true">Browse</div>
      {@render item('/', 'Home', true, iconHome)}
      {@render item('/search', 'Search', true, iconSearch)}
      {#if !$isGuest}
        {@render item('/discover', 'Discover', true, iconDiscover)}
      {/if}
    </div>

    <div class="nav-group" role="group" aria-label="Collection">
      <div class="group-label" aria-hidden="true">Collection</div>
      {@render item('/library', 'Library', false, iconLibrary)}
      {@render item('/playlists', 'Playlists', false, iconPlaylists)}
      {@render item('/offline', 'Offline', true, iconOffline)}
    </div>

    {#if !$isGuest}
      <div class="nav-group" role="group" aria-label="Manage">
        <div class="group-label" aria-hidden="true">Manage</div>
        {@render item('/tagger', 'Tagger', true, iconTagger)}
        {@render item('/downloads', 'Downloads', true, iconDownloads)}
      </div>
    {/if}
  </div>

  <div class="sidebar-bottom">
    {@render item('/settings', 'Settings', true, iconSettings)}
  </div>

  <button
    class="edge-toggle"
    onclick={() => sidebarCollapsed.update((v) => !v)}
    aria-label={$sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
    title={$sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
  ></button>
</nav>

<style>
  .sidebar {
    width: var(--sidebar-width);
    background: var(--bg-secondary);
    display: flex;
    flex-direction: column;
    padding: 20px 10px 16px;
    overflow-y: auto;
    flex-shrink: 0;
    border-right: 1px solid var(--border);
    transition: width 0.15s var(--ease);
    position: relative;
  }

  .sidebar.collapsed {
    width: 72px;
  }

  .sidebar.collapsed .logo-text,
  .sidebar.collapsed .group-label,
  .sidebar.collapsed .nav-item span {
    display: none;
  }

  .sidebar.collapsed .sidebar-logo {
    flex-direction: column;
    padding: 8px 0 16px;
    gap: 8px;
  }

  .sidebar.collapsed .logo-img {
    width: 32px;
    height: 32px;
  }

  .sidebar.collapsed .nav-group + .nav-group {
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--border);
  }

  .sidebar.collapsed .nav-item {
    justify-content: center;
    padding: 10px 0;
  }

  .edge-toggle {
    position: absolute;
    top: 0;
    right: 0;
    width: 8px;
    height: 100%;
    padding: 0;
    background: none;
    border: none;
    cursor: w-resize;
  }

  .sidebar.collapsed .edge-toggle {
    cursor: e-resize;
  }

  .edge-toggle::after {
    content: '';
    position: absolute;
    top: 0;
    right: 0;
    width: 2px;
    height: 100%;
    background: var(--accent);
    opacity: 0;
    transition: opacity 0.15s;
  }

  .edge-toggle:hover::after,
  .edge-toggle:focus-visible::after {
    opacity: 0.6;
  }

  .sidebar-logo {
    padding: 4px 12px 24px;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .logo-img {
    width: 32px;
    height: 32px;
    object-fit: contain;
    flex-shrink: 0;
  }

  .logo-text {
    font-size: 17px;
    font-weight: 600;
    color: var(--text-primary);
    letter-spacing: 0.01em;
  }

  .sidebar-nav {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .nav-group {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .group-label {
    padding: 0 12px 6px;
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-subdued);
  }

  .nav-item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 12px;
    border-radius: var(--radius-sm);
    color: var(--text-secondary);
    font-size: 13.5px;
    font-weight: 500;
    transition: background-color 0.15s var(--ease), color 0.15s var(--ease);
  }

  .nav-icon {
    width: 20px;
    height: 20px;
    flex-shrink: 0;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .nav-item:hover {
    color: var(--text-primary);
    background: color-mix(in srgb, var(--bg-elevated) 55%, transparent);
  }

  .nav-item.active {
    color: var(--text-primary);
    background: var(--bg-elevated);
  }

  .nav-item.active::before {
    content: '';
    position: absolute;
    left: -10px;
    top: 8px;
    bottom: 8px;
    width: 2px;
    border-radius: 2px;
    background: var(--accent);
  }

  .sidebar-bottom {
    margin-top: auto;
    padding-top: 12px;
    border-top: 1px solid var(--border);
  }
</style>
