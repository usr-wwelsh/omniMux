import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/svelte';

const api = vi.hoisted(() => ({
  guestStatus: vi.fn(),
  login: vi.fn(),
  guestLogin: vi.fn(),
}));

const goto = vi.hoisted(() => vi.fn());

vi.mock('$app/navigation', () => ({ goto }));
vi.mock('#lib/auth', () => ({ login: () => {} }));
vi.mock('#lib/api', () => ({ api }));

import Page from './+page.svelte';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('login page', () => {
  it('labels the username and password fields', () => {
    api.guestStatus.mockResolvedValue({ enabled: false });
    render(Page);
    expect(screen.getByLabelText('Username')).toBeTruthy();
    expect(screen.getByLabelText('Password')).toBeTruthy();
  });

  it('reveals the password when the toggle is pressed', async () => {
    api.guestStatus.mockResolvedValue({ enabled: false });
    render(Page);
    const input = screen.getByLabelText('Password') as HTMLInputElement;
    expect(input.type).toBe('password');
    await fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(input.type).toBe('text');
    await fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(input.type).toBe('password');
  });

  it('offers guest access as a button when enabled', async () => {
    api.guestStatus.mockResolvedValue({ enabled: true });
    render(Page);
    expect(await screen.findByRole('button', { name: 'Continue as guest' })).toBeTruthy();
  });

  it('hides guest access when disabled', async () => {
    api.guestStatus.mockResolvedValue({ enabled: false });
    render(Page);
    await waitFor(() => expect(api.guestStatus).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Continue as guest' })).toBeNull();
  });

  it('announces a failed sign-in as an alert', async () => {
    api.guestStatus.mockResolvedValue({ enabled: false });
    api.login.mockRejectedValue(new Error('Bad credentials'));
    render(Page);
    await fireEvent.input(screen.getByLabelText('Username'), { target: { value: 'a' } });
    await fireEvent.input(screen.getByLabelText('Password'), { target: { value: 'b' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Bad credentials');
  });

  it('plays an exit animation before navigating after sign-in', async () => {
    api.guestStatus.mockResolvedValue({ enabled: false });
    api.login.mockResolvedValue({ token: 't', role: 'user' });
    const { container } = render(Page);
    await fireEvent.input(screen.getByLabelText('Username'), { target: { value: 'a' } });
    await fireEvent.input(screen.getByLabelText('Password'), { target: { value: 'b' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(container.querySelector('.login-card.leaving')).toBeTruthy());
    expect(goto).not.toHaveBeenCalled();
    await waitFor(() => expect(goto).toHaveBeenCalledWith('/'), { timeout: 3000 });
  });

  it('greets the user by name while leaving', async () => {
    api.guestStatus.mockResolvedValue({ enabled: false });
    api.login.mockResolvedValue({ token: 't', role: 'user' });
    render(Page);
    await fireEvent.input(screen.getByLabelText('Username'), { target: { value: 'will' } });
    await fireEvent.input(screen.getByLabelText('Password'), { target: { value: 'b' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Welcome back, will')).toBeTruthy();
  });
});
