<script lang="ts">
  import { onMount } from 'svelte';
  import { errorMessage } from '#lib/errors';
  import { api } from '#lib/api';
  import { login } from '#lib/auth';
  import { goto } from '$app/navigation';

  let username = $state('');
  let password = $state('');
  let error = $state('');
  let loading = $state(false);
  let guestEnabled = $state(false);
  let guestLoading = $state(false);
  let showPassword = $state(false);
  let leaving = $state(false);
  let greetName = $state('');

  const EXIT_MS = 800;

  async function enter(name: string) {
    greetName = name;
    leaving = true;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    await new Promise((r) => setTimeout(r, reduced ? 0 : EXIT_MS));
    goto('/');
  }

  onMount(async () => {
    try {
      const status = await api.guestStatus();
      guestEnabled = status.enabled;
    } catch {
      // API not ready or unavailable — guest link stays hidden
    }
  });

  async function handleLogin(e: Event) {
    e.preventDefault();
    error = '';
    loading = true;
    try {
      const result = await api.login(username, password);
      login(result.token, username, result.role);
      await enter(username);
    } catch (err) {
      error = errorMessage(err, 'Login failed');
    } finally {
      loading = false;
    }
  }

  async function handleGuestLogin() {
    guestLoading = true;
    error = '';
    try {
      const result = await api.guestLogin();
      login(result.token, result.username, result.role);
      await enter(result.username);
    } catch (err) {
      error = errorMessage(err, 'Guest login failed');
    } finally {
      guestLoading = false;
    }
  }
</script>

<div class="login-page">
  <div class="login-card" class:leaving>
    <div class="login-logo">
      <img src="/logo.png" alt="" class="login-logo-img" />
      <h1 class="login-logo-text">omniMux</h1>
    </div>
    <p class="login-subtitle" class:welcome={leaving} aria-live="polite">
      {leaving ? `Welcome back, ${greetName}` : 'Sign in with your Navidrome account'}
    </p>

    <form onsubmit={handleLogin} inert={leaving}>
      <div class="login-error-slot" role="alert">
        {#if error}
          <div class="login-error">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true">
              <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm-.75 3.5h1.5v4.5h-1.5V4.5Zm.75 7.75a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8Z" />
            </svg>
            <span>{error}</span>
          </div>
        {/if}
      </div>

      <label class="login-label" for="login-username">Username</label>
      <input
        id="login-username"
        type="text"
        bind:value={username}
        class="login-input"
        autocomplete="username"
        required
      />

      <label class="login-label" for="login-password">Password</label>
      <div class="login-password">
        <input
          id="login-password"
          type={showPassword ? 'text' : 'password'}
          bind:value={password}
          class="login-input"
          autocomplete="current-password"
          required
        />
        <button
          type="button"
          class="login-reveal"
          aria-label={showPassword ? 'Hide password' : 'Show password'}
          onclick={() => (showPassword = !showPassword)}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12Z" />
            <circle cx="12" cy="12" r="3" />
            {#if showPassword}<path d="M3 3l18 18" />{/if}
          </svg>
        </button>
      </div>

      <button type="submit" class="login-btn" disabled={loading}>
        {#if loading}<span class="spinner" aria-hidden="true"></span>{/if}
        <span>{loading ? 'Signing in' : 'Sign in'}</span>
      </button>
    </form>

    {#if guestEnabled}
      <div class="login-divider"><span>or</span></div>
      <button class="guest-btn" onclick={handleGuestLogin} disabled={guestLoading}>
        {guestLoading ? 'Signing in' : 'Continue as guest'}
      </button>
    {/if}

    <p class="login-footer">Self-hosted · MIT</p>
  </div>
</div>

<style>
  .login-page {
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--bg-primary);
    padding: 16px;
  }

  .login-card {
    width: 100%;
    max-width: 400px;
    background: var(--bg-secondary);
    border: 1px solid var(--border);
    border-radius: 16px;
    box-shadow: 0 24px 64px color-mix(in srgb, var(--black) 28%, transparent);
    padding: 40px;
    animation: card-in 480ms cubic-bezier(0.16, 1, 0.3, 1) backwards;
  }

  .login-logo,
  .login-subtitle,
  form,
  .login-divider,
  .guest-btn,
  .login-footer {
    animation: rise 520ms cubic-bezier(0.16, 1, 0.3, 1) backwards;
  }

  .login-logo {
    animation-delay: 120ms;
  }
  .login-subtitle {
    animation-delay: 180ms;
  }
  form {
    animation-delay: 240ms;
  }
  .login-divider {
    animation-delay: 320ms;
  }
  .guest-btn {
    animation-delay: 360ms;
  }
  .login-footer {
    animation-delay: 420ms;
  }

  .login-logo-img {
    animation: settle 700ms cubic-bezier(0.16, 1, 0.3, 1) 120ms backwards;
  }

  @keyframes card-in {
    from {
      opacity: 0;
      transform: translateY(16px) scale(0.98);
    }
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
  }

  .login-card.leaving {
    pointer-events: none;
    animation: card-out 380ms cubic-bezier(0.7, 0, 0.84, 0) 420ms forwards;
  }

  .leaving form,
  .leaving .login-divider,
  .leaving .guest-btn,
  .leaving .login-footer {
    animation: fade-out 220ms ease-out forwards;
  }

  .login-subtitle.welcome {
    color: var(--text-primary);
    font-size: 15px;
    animation: welcome-in 360ms cubic-bezier(0.16, 1, 0.3, 1) 120ms backwards;
  }

  @keyframes card-out {
    to {
      opacity: 0;
      transform: translateY(-12px) scale(1.03);
    }
  }

  @keyframes fade-out {
    to {
      opacity: 0;
    }
  }

  @keyframes welcome-in {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }

  @keyframes settle {
    from {
      opacity: 0;
      transform: scale(0.8) rotate(-6deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .login-card,
    .login-logo,
    .login-logo-img,
    .login-subtitle,
    form,
    .login-divider,
    .guest-btn,
    .login-footer,
    .login-error,
    .login-card.leaving,
    .leaving form,
    .leaving .login-divider,
    .leaving .guest-btn,
    .leaving .login-footer,
    .login-subtitle.welcome {
      animation: none;
    }
    .spinner {
      animation-duration: 2s;
    }
  }

  .login-logo {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    margin-bottom: 6px;
  }

  .login-logo-img {
    width: 48px;
    height: 48px;
    object-fit: contain;
  }

  .login-logo-text {
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.5px;
  }

  .login-subtitle {
    color: var(--text-subdued);
    font-size: 13px;
    text-align: center;
    margin-bottom: 28px;
  }

  .login-error-slot {
    min-height: 0;
  }

  .login-error {
    display: flex;
    align-items: center;
    gap: 8px;
    background: color-mix(in srgb, var(--danger) 14%, transparent);
    color: var(--danger);
    padding: 10px 12px;
    border-radius: 8px;
    font-size: 13px;
    margin-bottom: 16px;
    animation: rise 200ms ease-out backwards;
  }

  .login-label {
    display: block;
    font-size: 12px;
    font-weight: 500;
    color: var(--text-secondary);
    margin-bottom: 6px;
  }

  .login-input {
    width: 100%;
    padding: 12px 14px;
    background: var(--bg-elevated);
    border: 1px solid var(--border);
    border-radius: 10px;
    color: var(--text-primary);
    font-size: 15px;
    margin-bottom: 16px;
    outline: none;
    transition: border-color 0.15s, box-shadow 0.15s;
  }

  .login-input:focus {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 25%, transparent);
  }

  .login-password {
    position: relative;
  }

  .login-password .login-input {
    padding-right: 44px;
  }

  .login-reveal {
    position: absolute;
    top: 0;
    right: 0;
    height: 46px;
    width: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: none;
    border: none;
    color: var(--text-subdued);
    cursor: pointer;
    border-radius: 0 10px 10px 0;
    transition: color 0.15s;
  }

  .login-reveal:hover {
    color: var(--text-primary);
  }

  .login-reveal:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }

  .login-btn {
    width: 100%;
    height: 46px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    margin-top: 4px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 15px;
    font-weight: 600;
    border-radius: 10px;
    transition: background 0.15s;
  }

  .login-btn:hover:not(:disabled) {
    background: var(--accent-hover);
  }

  .login-btn:focus-visible,
  .guest-btn:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .login-btn:disabled,
  .guest-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .spinner {
    width: 14px;
    height: 14px;
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .login-divider {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 20px 0;
    color: var(--text-subdued);
    font-size: 12px;
  }

  .login-divider::before,
  .login-divider::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--border);
  }

  .guest-btn {
    width: 100%;
    height: 46px;
    background: transparent;
    color: var(--text-primary);
    border: 1px solid var(--border);
    border-radius: 10px;
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s;
  }

  .guest-btn:hover:not(:disabled) {
    background: var(--bg-elevated);
    border-color: var(--text-subdued);
  }

  .login-footer {
    margin-top: 28px;
    text-align: center;
    font-size: 11px;
    color: var(--text-subdued);
  }
</style>
