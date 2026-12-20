<script lang="ts">
  import { onMount } from 'svelte';
  import { errorMessage } from '#lib/errors';
  import { theme, customThemes, importCustomTheme, removeCustomTheme, type Theme } from '#lib/stores/theme';
  import { exportCustomTheme, COLOR_KEYS } from '#lib/customTheme';
  import {
    crossfadeDuration, beatmatchEnabled, bpmTolerance,
    visCycleInterval, ambientIdleMinutes,
    djPersonality, PERSONALITY_CONFIGS, type DJPersonality,
  } from '#lib/stores/autodj';
  import { auth, isGuest, login, logout } from '#lib/auth';
  import { goto } from '$app/navigation';
  import { api, type KnownDevice } from '#lib/api';
  import OfflineStorage from '../../components/OfflineStorage.svelte';

  const themes: { value: Theme; label: string; description: string }[] = [
    { value: 'spotify', label: 'Spotify', description: 'Dark green — the default look' },
    { value: 'light', label: 'Light', description: 'Clean and bright — simple light mode' },
    { value: 'waybar', label: 'Waybar', description: 'Flat grey — matches Waybar / desktop themes' },
    { value: 'win98', label: 'Win98', description: 'Silver & navy — classic Windows 98 vibes' },
    { value: 'bubblegum', label: 'Bubblegum', description: 'Flat light pink mono — sweet and simple' },
    { value: 'amber', label: 'Amber', description: 'Warm amber glow — old IBM monitor' },
    { value: 'init-launcher', label: 'Turtle', description: 'Soft cartoon greens with headphone blue accent' },
    { value: 'midnight', label: 'Midnight', description: 'Deep navy with brushed gold' },
    { value: 'graphite', label: 'Graphite', description: 'Neutral charcoal with steel blue' },
    { value: 'ivory', label: 'Ivory', description: 'Warm paper with burgundy ink' },
    { value: 'nordic', label: 'Nordic', description: 'Cool slate with frost blue' },
    { value: 'obsidian', label: 'Obsidian', description: 'Near-black with champagne' },
  ];

  let themeError = $state('');

  async function onThemeFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    themeError = '';
    try {
      const t = importCustomTheme(await file.text());
      theme.set(`custom:${t.id}`);
    } catch (err) {
      themeError = errorMessage(err);
    }
  }

  function downloadText(name: string, text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportActive() {
    const t = $customThemes.find((c) => `custom:${c.id}` === $theme);
    if (t) downloadText(`${t.id}.omnimux-theme.json`, exportCustomTheme(t));
  }

  function exportTemplate() {
    const colors = Object.fromEntries(
      COLOR_KEYS.map((k) => [k, getComputedStyle(document.documentElement).getPropertyValue(`--${k}`).trim()]),
    );
    downloadText('my-theme.omnimux-theme.json', JSON.stringify({ name: 'My Theme', colors }, null, 2));
  }

  const visCycleOptions: { value: 'track' | '15' | '30' | '60'; label: string }[] = [
    { value: 'track', label: 'Per track' },
    { value: '15', label: '15s' },
    { value: '30', label: '30s' },
    { value: '60', label: '60s' },
  ];

  const ambientOptions: { value: number; label: string }[] = [
    { value: 0, label: 'Off' },
    { value: 0.5, label: '30s' },
    { value: 1, label: '1 min' },
    { value: 5, label: '5 min' },
    { value: 15, label: '15 min' },
    { value: 30, label: '30 min' },
  ];

  const personalities = Object.entries(PERSONALITY_CONFIGS) as [DJPersonality, typeof PERSONALITY_CONFIGS[DJPersonality]][];

  let guestEnabled = $state(false);
  let guestToggling = $state(false);
  let guestError = $state('');

  // null while checking; true/false once we know whether deploy/omnimux_updater.py
  // is actually reachable on the host. Installing it (deploy/install.sh) is
  // itself the opt-in — there's no separate switch to flip afterward.
  let updaterDetected = $state<boolean | null>(null);

  let knownDevices = $state<KnownDevice[]>([]);
  let thisDeviceId = $state('');

  let moodBackfilling = $state(false);
  let moodSyncing = $state(false);
  let moodResult = $state<string | null>(null);
  let moodError = $state('');

  async function loadDevices() {
    try {
      knownDevices = await api.getKnownDevices();
    } catch {
      knownDevices = [];
    }
  }

  onMount(async () => {
    if (!$isGuest) {
      const status = await api.guestStatus();
      guestEnabled = status.enabled;
      try {
        const updateStatus = await api.getUpdateStatus();
        updaterDetected = updateStatus.available;
      } catch {
        updaterDetected = false;
      }
    }
    thisDeviceId = localStorage.getItem('omnimux-device-id') || '';
    loadDevices();
  });

  function signOut() {
    logout();
    goto('/login');
  }

  async function forget(device_id: string) {
    const { token } = await api.forgetDevice(device_id);
    login(token, $auth.username, $auth.role);
    knownDevices = knownDevices.filter((d) => d.device_id !== device_id);
  }

  function relativeTime(iso: string): string {
    const then = new Date(iso).getTime();
    const secs = Math.max(0, Math.floor((Date.now() - then) / 1000));
    if (secs < 60) return 'just now';
    const mins = Math.floor(secs / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days}d ago`;
    return new Date(iso).toLocaleDateString();
  }

  async function toggleGuest() {
    guestToggling = true;
    guestError = '';
    try {
      await api.setGuestEnabled(!guestEnabled);
      guestEnabled = !guestEnabled;
    } catch (e) {
      guestError = errorMessage(e, 'Failed to update guest access');
    } finally {
      guestToggling = false;
    }
  }

  async function backfillMoods() {
    moodBackfilling = true;
    moodResult = null;
    moodError = '';
    try {
      const result = await api.backfillMoods();
      moodResult = `Analyzed ${result.updated} of ${result.total} tracks. Now click "Sync mood playlists".`;
    } catch (e) {
      moodError = errorMessage(e, 'Failed to analyze moods');
    } finally {
      moodBackfilling = false;
    }
  }

  async function syncMoods() {
    moodSyncing = true;
    moodResult = null;
    moodError = '';
    try {
      const result = await api.syncMoodPlaylists();
      const moods = Object.entries(result.synced);
      moodResult = moods.length === 0
        ? 'No mood data found. Download some tracks first.'
        : `Synced: ${moods.map(([m, n]) => `${m} (${n})`).join(', ')}`;
    } catch (e) {
      moodError = errorMessage(e, 'Failed to sync mood playlists');
    } finally {
      moodSyncing = false;
    }
  }
</script>

<div class="settings">
  <h1 class="page-title">Settings</h1>

  <section class="settings-section">
    <h2 class="section-title">Appearance</h2>

    <div class="setting-row">
      <div class="setting-info">
        <span class="setting-name">Theme</span>
        <span class="setting-desc">Choose the color scheme for the app</span>
      </div>
      <div class="theme-options">
        {#each themes as t (t.value)}
          <button
            class="theme-btn"
            class:active={$theme === t.value}
            onclick={() => theme.set(t.value)}
          >
            <span class="theme-swatch" data-theme={t.value}></span>
            <span class="theme-btn-label">{t.label}</span>
            <span class="theme-btn-desc">{t.description}</span>
          </button>
        {/each}
        {#each $customThemes as c (c.id)}
          <button
            class="theme-btn"
            class:active={$theme === `custom:${c.id}`}
            onclick={() => theme.set(`custom:${c.id}`)}
          >
            <span
              class="theme-swatch"
              style:background={c.colors['bg-primary']}
              style:border="1px solid {c.colors.accent}"
            ></span>
            <span class="theme-btn-label">{c.name}</span>
            <span class="theme-btn-desc">Custom</span>
          </button>
        {/each}
      </div>
    </div>

    <div class="setting-row">
      <div class="setting-info">
        <span class="setting-name">Custom themes</span>
        <span class="setting-desc">Import or export a theme as JSON — share your own</span>
      </div>
      <div class="theme-actions">
        <label class="theme-action">
          Import
          <input type="file" accept=".json,application/json" hidden onchange={onThemeFile} />
        </label>
        <button class="theme-action" onclick={exportTemplate}>Export template</button>
        {#if $theme.startsWith('custom:')}
          <button class="theme-action" onclick={exportActive}>Export current</button>
          <button class="theme-action" onclick={() => removeCustomTheme($theme.slice(7))}>Delete current</button>
        {/if}
      </div>
      {#if themeError}<span class="setting-desc" role="alert">{themeError}</span>{/if}
    </div>
  </section>

  <section class="settings-section">
    <h2 class="section-title">Auto DJ</h2>

    <div class="setting-row">
      <div class="setting-info">
        <span class="setting-name">DJ Personality</span>
        <span class="setting-desc">Controls song selection, pacing, and mix style when Auto DJ is active</span>
      </div>
      <div class="personality-options">
        {#each personalities as [key, config] (key)}
          <button
            class="personality-btn"
            class:active={$djPersonality === key}
            onclick={() => djPersonality.set(key)}
          >
            <span class="personality-name">{config.label}</span>
            <span class="personality-desc">{config.description}</span>
          </button>
        {/each}
      </div>
    </div>

    <div class="setting-row">
      <div class="setting-info">
        <span class="setting-name">Crossfade</span>
        <span class="setting-desc">Fade between tracks when Auto DJ is active</span>
      </div>
      <div class="slider-row">
        <input
          type="range" min="0" max="30" step="0.5"
          bind:value={$crossfadeDuration}
          class="slider"
        />
        <span class="slider-val">{$crossfadeDuration === 0 ? 'Off' : `${$crossfadeDuration}s`}</span>
      </div>
    </div>

    <div class="setting-row" class:dimmed={$crossfadeDuration === 0}>
      <div class="setting-info">
        <span class="setting-name">Beatmatch on crossfade</span>
        <span class="setting-desc">Pitch-shift incoming track to match tempo, then release</span>
      </div>
      <button
        class="toggle-btn"
        class:active={$beatmatchEnabled}
        disabled={$crossfadeDuration === 0}
        onclick={() => beatmatchEnabled.update((v) => !v)}
      >{$beatmatchEnabled ? 'On' : 'Off'}</button>
    </div>

    <div class="setting-row">
      <div class="setting-info">
        <span class="setting-name">BPM match tolerance</span>
        <span class="setting-desc">How close song BPMs need to be when auto-queuing</span>
      </div>
      <div class="slider-row">
        <input
          type="range" min="5" max="20" step="1"
          bind:value={$bpmTolerance}
          class="slider"
        />
        <span class="slider-val">±{$bpmTolerance}%</span>
      </div>
    </div>
  </section>

  <section class="settings-section">
    <h2 class="section-title">Visualizer</h2>

    <div class="setting-row">
      <div class="setting-info">
        <span class="setting-name">Cycle interval</span>
        <span class="setting-desc">How often Milkdrop switches presets</span>
      </div>
      <div class="segment-group">
        {#each visCycleOptions as opt (opt.value)}
          <button
            class="segment-btn"
            class:active={$visCycleInterval === opt.value}
            onclick={() => visCycleInterval.set(opt.value)}
          >{opt.label}</button>
        {/each}
      </div>
    </div>
  </section>

  <section class="settings-section">
    <h2 class="section-title">Ambient Mode</h2>

    <div class="setting-row">
      <div class="setting-info">
        <span class="setting-name">Screen saver delay</span>
        <span class="setting-desc">Auto-enter fullscreen art view after this long with no interaction</span>
      </div>
      <div class="segment-group">
        {#each ambientOptions as opt (opt.value)}
          <button
            class="segment-btn"
            class:active={$ambientIdleMinutes === opt.value}
            onclick={() => ambientIdleMinutes.set(opt.value)}
          >{opt.label}</button>
        {/each}
      </div>
    </div>
  </section>

  <section class="settings-section">
    <h2 class="section-title">Devices</h2>
    <div class="setting-info" style="margin-bottom: 16px;">
      <span class="setting-desc">Devices that have connected to your account. Switching networks no longer drops playback — your session and queue follow you across devices.</span>
    </div>

    {#if knownDevices.length === 0}
      <p class="empty-text">No devices yet.</p>
    {:else}
      <ul class="device-list">
        {#each knownDevices as device (device.device_id)}
          <li class="device-row">
            <span class="device-icon" class:active={device.is_active}>
              {#if device.device_type === 'phone'}
                <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M17 1.01L7 1c-1.1 0-2 .9-2 2v18c0 1.1.9 2 2 2h10c1.1 0 2-.9 2-2V3c0-1.1-.9-1.99-2-1.99zM17 19H7V5h10v14z"/></svg>
              {:else if device.device_type === 'tablet'}
                <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M21 4H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h18c1.1 0 1.99-.9 1.99-2L23 6c0-1.1-.9-2-2-2zm-2 14H5V6h14v12z"/></svg>
              {:else if device.device_type === 'laptop'}
                <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M20 18c1.1 0 1.99-.9 1.99-2L22 6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2H0v2h24v-2h-4zM4 6h16v10H4V6z"/></svg>
              {:else if device.device_type === 'desktop'}
                <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M21 2H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h7v2H8v2h8v-2h-2v-2h7c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H3V4h18v12z"/></svg>
              {:else}
                <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z"/></svg>
              {/if}
            </span>
            <div class="device-meta">
              <div class="device-title">
                {device.device_name}
                {#if device.device_id === thisDeviceId}<span class="badge this">This device</span>{/if}
                {#if device.is_active}<span class="badge active">Active now</span>{/if}
              </div>
              <div class="device-sub">
                {[device.os, device.browser].filter(Boolean).join(' · ')}
                {#if !device.is_active} · seen {relativeTime(device.last_seen)}{/if}
              </div>
            </div>
            {#if device.device_id !== thisDeviceId}
              <button class="forget-btn" onclick={() => forget(device.device_id)}>Forget</button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  {#if !$isGuest}
  <section class="settings-section">
    <h2 class="section-title">Mood Playlists</h2>
    <div class="setting-info" style="margin-bottom: 16px;">
      <span class="setting-desc">Auto-generated "Mood: …" playlists built from per-track mood analysis. New downloads are analyzed automatically — these actions backfill older tracks and (re)build the playlists from whatever mood data exists.</span>
    </div>

    <div class="mood-actions">
      <button class="action-btn" onclick={backfillMoods} disabled={moodBackfilling || moodSyncing}>
        {moodBackfilling ? 'Analyzing…' : 'Analyze moods'}
      </button>
      <button class="action-btn" onclick={syncMoods} disabled={moodSyncing || moodBackfilling}>
        {moodSyncing ? 'Syncing…' : 'Sync mood playlists'}
      </button>
    </div>
    {#if moodError}
      <p class="guest-error">{moodError}</p>
    {/if}
    {#if moodResult}
      <p class="mood-result">{moodResult}</p>
    {/if}
  </section>
  {/if}

  {#if !$isGuest}
  <section class="settings-section">
    <h2 class="section-title">Guest Access</h2>

    <div class="setting-row">
      <div class="setting-info">
        <span class="setting-name">Allow guest login</span>
        <span class="setting-desc">Creates an <code>omnimux_guest</code> account on Navidrome and shows a guest login link on the sign-in page. Guests can listen and use Auto DJ but cannot search YouTube or download tracks.</span>
      </div>
      <button
        class="toggle-btn"
        class:active={guestEnabled}
        disabled={guestToggling}
        onclick={toggleGuest}
      >{guestEnabled ? 'On' : 'Off'}</button>
    </div>
    {#if guestError}
      <p class="guest-error">{guestError}</p>
    {/if}
  </section>
  {/if}

  {#if !$isGuest}
  <section class="settings-section">
    <h2 class="section-title">Updates</h2>

    <div class="setting-row">
      <div class="setting-info">
        <span class="setting-name">Auto-update</span>
        {#if updaterDetected === null}
          <span class="setting-desc">Checking for the host update helper…</span>
        {:else if updaterDetected}
          <span class="setting-desc">
            Installed — a banner with the changelog and an update button appears here whenever a new commit lands.
          </span>
        {:else}
          <span class="setting-desc">
            Not installed. On the server, run:
          </span>
          <code class="install-cmd">sudo ./deploy/install.sh && docker compose up -d</code>
        {/if}
      </div>
    </div>
  </section>
  {/if}

  {#if !$isGuest}
  <section class="settings-section">
    <h2 class="section-title">Audio Format</h2>

    <p class="info-note">
      omniMux caches downloads as <strong>Opus</strong> at 128&nbsp;kbps — perceptually
      comparable to a 256&nbsp;kbps MP3 at roughly half the storage, which adds up fast
      once a library runs to thousands of tracks.
    </p>
    <p class="info-note">
      If you need MP3 for a car stereo, an older player, or anything that won't read Opus,
      Navidrome's own web interface can export your files directly, and its transcoding
      settings can serve MP3 to any client that asks for it. Your library stays small on
      disk and portable on the way out.
    </p>
  </section>
  {/if}

  <OfflineStorage />

  <section class="settings-section">
    <h2 class="section-title">Account</h2>
    <div class="account-row">
      <div class="setting-info">
        <span class="setting-name">Signed in as</span>
        <span class="setting-desc account-name">{$auth.username}</span>
      </div>
      <button class="signout-btn" onclick={signOut}>Sign out</button>
    </div>
  </section>

  <section class="settings-section">
    <h2 class="section-title">About</h2>

    <div class="about-hero">
      <img src="/logo.png" alt="omniMux" class="about-logo" />
      <div class="about-hero-text">
        <span class="about-name">omniMux</span>
        <span class="about-tagline">Multi-device music player with VJ visualizers</span>
        <span class="about-version">{__APP_VERSION__ === 'dev' ? 'dev' : `v${__APP_VERSION__}`}</span>
      </div>
    </div>

    <div class="about-links">
      <a class="about-link" href="https://git.wwel.sh/omnimux" target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"/></svg>
        Contribute on GitHub
      </a>
    </div>

    <p class="about-shoutout">Shout out to my dear friends Sam and Derick.</p>
  </section>
</div>

<style>
  .settings {
    max-width: 640px;
  }

  .page-title {
    font-size: 28px;
    font-weight: 700;
    margin-bottom: 32px;
  }

  .settings-section {
    margin-bottom: 40px;
  }

  .section-title {
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.8px;
    color: var(--text-subdued);
    margin-bottom: 16px;
  }

  .setting-row {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .setting-info {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .setting-name {
    font-size: 15px;
    font-weight: 600;
    color: var(--text-primary);
  }

  .setting-desc {
    font-size: 13px;
    color: var(--text-secondary);
  }

  .info-note {
    font-size: 13px;
    line-height: 1.6;
    color: var(--text-secondary);
    max-width: 620px;
  }

  .info-note + .info-note { margin-top: 12px; }

  .info-note strong { color: var(--text-primary); font-weight: 600; }

  .theme-options {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .theme-btn {
    flex: 1 1 160px;
    max-width: 200px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    padding: 14px;
    border-radius: 8px;
    border: 2px solid transparent;
    background: var(--bg-elevated);
    text-align: left;
    transition: border-color 0.15s, background 0.15s;
    cursor: pointer;
  }

  .theme-btn:hover {
    border-color: var(--text-subdued);
  }

  .theme-btn.active {
    border-color: var(--accent);
  }

  .theme-swatch {
    width: 100%;
    height: 32px;
    border-radius: 4px;
    display: block;
  }

  .theme-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .theme-action {
    padding: 8px 14px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font-size: 13px;
    cursor: pointer;
  }

  .theme-action:hover {
    border-color: var(--text-subdued);
  }

  [data-theme="midnight"] {
    background: #0B1020;
    border: 1px solid #C9A961;
  }

  [data-theme="graphite"] {
    background: #161718;
    border: 1px solid #6C9BD2;
  }

  [data-theme="ivory"] {
    background: #FAF7F2;
    border: 1px solid #7A2E3A;
  }

  [data-theme="nordic"] {
    background: #2E3440;
    border: 1px solid #88C0D0;
  }

  [data-theme="obsidian"] {
    background: #0A0A0B;
    border: 1px solid #D4B483;
  }

  [data-theme="spotify"] {
    background: #121212;
    border: 1px solid #1DB954;
  }

  [data-theme="light"] {
    background: #ffffff;
    border: 1px solid #e0e0e5;
  }

  [data-theme="waybar"] {
    background: #3B3E47;
    border: 1px solid #B8B8B8;
  }

  [data-theme="win98"] {
    background: linear-gradient(135deg, #C0C0C0 60%, #008080 100%);
    border: 2px solid #000080;
  }

  [data-theme="bubblegum"] {
    background: linear-gradient(135deg, #FDF0F4 0%, #F2D6E4 100%);
    border: 1px solid #C03860;
  }

  [data-theme="amber"] {
    background: #0A0700;
    border: 1px solid #FFB000;
    box-shadow: 0 0 6px #FFB00044;
  }

  [data-theme="init-launcher"] {
    background: linear-gradient(135deg, #EAE4B8 0%, #8AAE84 100%);
    border: 1px solid #5BAAD0;
  }

  .theme-btn-label {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-primary);
  }

  .theme-btn-desc {
    font-size: 12px;
    color: var(--text-secondary);
  }

  .slider-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .slider {
    flex: 1;
    accent-color: var(--accent);
    height: 4px;
    cursor: pointer;
  }

  .slider-val {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-primary);
    min-width: 56px;
    text-align: right;
  }

  .toggle-btn {
    padding: 6px 18px;
    border-radius: 20px;
    border: 2px solid var(--border);
    background: var(--bg-elevated);
    color: var(--text-secondary);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s, color 0.15s;
    white-space: nowrap;
  }

  .toggle-btn.active {
    border-color: var(--accent);
    background: var(--accent);
    color: #fff;
  }

  .toggle-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .dimmed {
    opacity: 0.45;
  }

  .install-cmd {
    display: block;
    margin-top: 6px;
    padding: 8px 12px;
    background: var(--bg-elevated);
    border: 1px solid var(--border);
    border-radius: 6px;
    font-size: 12px;
    color: var(--text-primary);
    user-select: all;
    width: fit-content;
  }

  .segment-group {
    display: flex;
    gap: 0;
    border-radius: 8px;
    overflow: hidden;
    border: 2px solid var(--border);
  }

  .segment-btn {
    flex: 1;
    padding: 6px 12px;
    border: none;
    border-right: 1px solid var(--border);
    background: var(--bg-elevated);
    color: var(--text-secondary);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.12s, color 0.12s;
  }

  .segment-btn:last-child {
    border-right: none;
  }

  .segment-btn.active {
    background: var(--accent);
    color: #fff;
  }

  .guest-error {
    margin-top: 8px;
    font-size: 13px;
    color: var(--danger);
  }

  .mood-actions {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
  }

  .action-btn {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-primary);
    padding: 8px 16px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--bg-elevated);
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s;
  }

  .action-btn:hover:not(:disabled) {
    border-color: var(--accent);
  }

  .action-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .mood-result {
    margin-top: 8px;
    font-size: 13px;
    color: var(--text-secondary);
  }

  .empty-text {
    font-size: 13px;
    color: var(--text-secondary);
  }

  .device-list {
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .device-row {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 12px 14px;
    border-radius: 8px;
    background: var(--bg-elevated);
  }

  .device-icon {
    color: var(--text-subdued);
    display: flex;
    flex-shrink: 0;
  }

  .device-icon.active {
    color: var(--accent);
  }

  .device-meta {
    flex: 1;
    min-width: 0;
  }

  .device-title {
    font-size: 15px;
    font-weight: 600;
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .device-sub {
    font-size: 12px;
    color: var(--text-secondary);
    margin-top: 2px;
  }

  .badge {
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    padding: 2px 7px;
    border-radius: 10px;
  }

  .badge.this {
    background: var(--bg-highlight);
    color: var(--text-secondary);
  }

  .badge.active {
    background: color-mix(in srgb, var(--accent) 20%, transparent);
    color: var(--accent);
  }

  .forget-btn {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-secondary);
    padding: 6px 12px;
    border-radius: 6px;
    border: 1px solid var(--border);
    flex-shrink: 0;
    transition: color 0.15s, border-color 0.15s;
  }

  .account-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }

  .signout-btn {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-primary);
    padding: 10px 20px;
    border-radius: 8px;
    border: 1px solid var(--border);
    flex-shrink: 0;
    cursor: pointer;
    transition: color 0.15s, border-color 0.15s;
  }

  .signout-btn:hover {
    color: var(--danger);
    border-color: var(--danger);
  }

  .forget-btn:hover {
    color: var(--danger);
    border-color: var(--danger);
  }

  code {
    font-family: monospace;
    background: var(--bg-elevated);
    padding: 1px 5px;
    border-radius: 4px;
    font-size: 12px;
  }

  .about-hero {
    display: flex;
    align-items: center;
    gap: 20px;
    padding: 24px;
    border-radius: 12px;
    background: var(--bg-elevated);
    border: 2px solid var(--border);
    margin-bottom: 12px;
  }

  .about-logo {
    width: 80px;
    height: 80px;
    object-fit: contain;
    flex-shrink: 0;
  }

  .about-hero-text {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .about-name {
    font-size: 22px;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.4px;
  }

  .about-tagline {
    font-size: 13px;
    color: var(--text-secondary);
  }

  .about-version {
    font-size: 11px;
    color: var(--text-subdued);
    font-family: monospace;
    margin-top: 2px;
  }

  .about-links {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
  }

  .about-link {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 14px;
    border-radius: 8px;
    border: 2px solid var(--border);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font-size: 13px;
    font-weight: 600;
    text-decoration: none;
    transition: border-color 0.15s;
    white-space: nowrap;
  }

  .about-link:hover {
    border-color: var(--accent);
  }

  .about-shoutout {
    margin: 14px 0 0;
    font-size: 12px;
    color: var(--text-subdued);
  }

  .personality-options {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .personality-btn {
    flex: 1 1 140px;
    max-width: 180px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    padding: 12px 14px;
    border-radius: 8px;
    border: 2px solid transparent;
    background: var(--bg-elevated);
    text-align: left;
    transition: border-color 0.15s, background 0.15s;
    cursor: pointer;
  }

  .personality-btn:hover {
    border-color: var(--text-subdued);
  }

  .personality-btn.active {
    border-color: var(--accent);
  }

  .personality-name {
    font-size: 13px;
    font-weight: 700;
    color: var(--text-primary);
  }

  .personality-desc {
    font-size: 12px;
    color: var(--text-secondary);
    line-height: 1.3;
  }
</style>
