import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Auth } from './account';
import { SiteContext, type SiteState } from './context';

function form(page = 'auth/signin', googleEnabled = true, params = '') {
  const value = {
    v: { page, params: new URLSearchParams(params) },
    googleEnabled,
    ready: true,
    user: null,
  } as SiteState;
  render(
    <SiteContext.Provider value={value}>
      <Auth />
    </SiteContext.Provider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('CentrePass account access', () => {
  it.each(['auth/signin', 'auth/signup'])(
    'offers Google independently of password fields on %s',
    async (page) => {
      const request = vi
        .fn()
        .mockResolvedValue(Response.json({ error: 'Try again later.' }, { status: 429 }));
      vi.stubGlobal('fetch', request);
      form(page, true, 'next=%2Fmatch%2F123');
      fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'fan@example.test' } });
      const button = screen.getByRole('button', { name: 'Continue with Google' });
      fireEvent.click(button);
      expect(button).toBeDisabled();
      expect(await screen.findByRole('alert')).toHaveTextContent('Try again later.');
      expect(button).toBeEnabled();
      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith(
        '/api/auth/google',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ next: '/match/123', connect: false }),
        }),
      );
    },
  );

  it('retains password sign-in when Google is disabled', () => {
    form('auth/signin', false);
    expect(screen.queryByText('Continue with Google')).toBeNull();
    expect(screen.queryByText('or')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it('explains how to connect an existing account and keeps the destination on the site', () => {
    form('auth/signin', true, 'google=existing&next=//other.example/');
    expect(screen.getByRole('alert')).toHaveTextContent('Sign in with your password');
    expect(screen.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/auth/signup');
  });
});
