<script lang="ts">
  import { page } from '$app/state';
  import { logout, isGuest } from '#lib/auth';
  import { goto } from '$app/navigation';
  import { sidebarCollapsed } from '#lib/stores/ui';

  function handleLogout() {
    logout();
    goto('/login');
  }
</script>

<nav class="sidebar" class:collapsed={$sidebarCollapsed}>
  <div class="sidebar-logo">
    <img src="/logo.png" alt="omniMux" class="logo-img" />
    <span class="logo-text">omniMux</span>
  </div>

  <div class="sidebar-nav">
    <a href="/" class="nav-item" class:active={page.url.pathname === '/'} title="Home">
      <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/></svg>
      <span>Home</span>
    </a>
    <a href="/search" class="nav-item" class:active={page.url.pathname === '/search'} title="Search">
      <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>
      <span>Search</span>
    </a>
    {#if !$isGuest}
    <a href="/discover" class="nav-item" class:active={page.url.pathname === '/discover'} title="Discover">
      <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>
      <span>Discover</span>
    </a>
    {/if}
    <a href="/library" class="nav-item" class:active={page.url.pathname.startsWith('/library')} title="Library">
      <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-1 9h-4v4h-2v-4H9V9h4V5h2v4h4v2z"/></svg>
      <span>Library</span>
    </a>
    <a href="/playlists" class="nav-item" class:active={page.url.pathname.startsWith('/playlists')} title="Playlists">
      <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zM17 6v8.18c-.31-.11-.65-.18-1-.18-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3V8h3V6h-5z"/></svg>
      <span>Playlists</span>
    </a>
    <a href="/offline" class="nav-item" class:active={page.url.pathname === '/offline'} title="Offline">
      <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-2 15-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>
      <span>Offline</span>
    </a>
    {#if !$isGuest}
    <a href="/tagger" class="nav-item" class:active={page.url.pathname === '/tagger'} title="Tagger">
      <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M17.63 5.84C17.27 5.33 16.67 5 16 5L5 5.01C3.9 5.01 3 5.9 3 7v10c0 1.1.9 1.99 2 1.99L16 19c.67 0 1.27-.33 1.63-.84L22 12l-4.37-6.16z"/></svg>
      <span>Tagger</span>
    </a>
    <a href="/downloads" class="nav-item" class:active={page.url.pathname === '/downloads'} title="Downloads">
      <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
      <span>Downloads</span>
    </a>
    {/if}
  </div>

  <div class="sidebar-bottom">
    <a href="/settings" class="nav-item" class:active={page.url.pathname === '/settings'} title="Settings">
      <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>
      <span>Settings</span>
    </a>
    <button class="nav-item logout-btn" onclick={handleLogout} title="Sign out">
      <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z"/></svg>
      <span>Sign out</span>
    </button>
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
    padding: 16px 8px;
    overflow-y: auto;
    flex-shrink: 0;
    transition: width 0.15s;
    position: relative;
  }

  .sidebar.collapsed {
    width: 72px;
  }

  .sidebar.collapsed .logo-text,
  .sidebar.collapsed .nav-item span {
    display: none;
  }

  .sidebar.collapsed .sidebar-logo {
    flex-direction: column;
    padding: 8px 0 16px;
    gap: 8px;
  }

  .sidebar.collapsed .logo-img {
    width: 36px;
    height: 36px;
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
    background: var(--accent, var(--text-secondary));
    opacity: 0;
    transition: opacity 0.15s;
  }

  .edge-toggle:hover::after,
  .edge-toggle:focus-visible::after {
    opacity: 0.6;
  }

  .sidebar-logo {
    padding: 8px 16px 24px;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .logo-img {
    width: 48px;
    height: 48px;
    object-fit: contain;
    flex-shrink: 0;
  }

  .logo-text {
    font-size: 22px;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.5px;
  }

  .sidebar-nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .nav-item {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 10px 16px;
    border-radius: 6px;
    color: var(--text-secondary);
    font-size: 14px;
    font-weight: 600;
    transition: all 0.15s;
  }

  .nav-item:hover {
    color: var(--text-primary);
  }

  .nav-item.active {
    color: var(--text-primary);
    background: var(--bg-elevated);
  }

  .sidebar-bottom {
    margin-top: auto;
    padding-top: 8px;
    border-top: 1px solid var(--border);
  }

  .logout-btn {
    width: 100%;
    background: none;
    border: none;
    text-align: left;
    cursor: pointer;
    font-size: inherit;
    font-family: inherit;
  }
</style>
