import { useState, type FormEvent } from 'react';
import { ArrowUpRight, Eye, EyeOff, LogOut, ShieldCheck, Star, Bell, Heart } from 'lucide-react';
import { canonical, editionTitle, type Account, type Fixture } from '../lib/sport/data';
import { teamUrl } from '../lib/sport/routes';
import { Calendar } from './match';
import { Badge, Empty, Loading, MatchRow, Save, SectionTitle } from './common';
import { fetchJson, submitJson, useSite } from './context';

export function afterLogin(path: string | null) {
  if (!path || !/^\/(?![\/\\])/.test(path) || /[\x00-\x1F]/.test(path)) return '/settings';
  const url = new URL(path, canonical);
  if (
    url.origin !== canonical ||
    /^\/(?:auth|api|admin)(?:\/|$)/.test(url.pathname) ||
    url.pathname.startsWith('//')
  )
    return '/settings';
  return url.pathname + url.search + url.hash;
}

export function Auth() {
  const { v, ready, logIn, go, message, user } = useSite();
  const signup = v.page === 'auth/signup';
  const next = afterLogin(v.params.get('next') ?? v.params.get('callbackUrl'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reveal, toggle] = useState(false);
  if (user) return <Settings />;
  const title = signup ? 'Create an account' : 'Sign in';
  const other =
    (signup ? '/auth/signin' : '/auth/signup') +
    (next !== '/settings' ? '?next=' + encodeURIComponent(next) : '');
  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (busy || !ready) return;
    const form = new FormData(ev.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    if (signup && new TextEncoder().encode(password).length > 72)
      return setError('That password is too long. Use up to 72 bytes.');
    setBusy(true);
    setError('');
    let registered = false;
    try {
      if (signup) {
        const name = String(form.get('name') ?? '').trim();
        await submitJson('/api/auth/signup', { email, name, password });
        registered = true;
      }
      await submitJson('/api/auth/signin', { email, password });
      const result = await fetchJson<{ user: Account | null }>('/api/auth/session');
      if (!result.user) throw new Error('We couldn’t start a session. Please allow cookies and try again.');
      logIn(result.user);
      message('Signed in');
      go(next, true);
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Something went wrong. Please try again.';
      setError(
        registered && reason.startsWith('Check your email')
          ? 'Try signing in with your existing password.'
          : reason,
      );
      setBusy(false);
    }
  }
  return (
    <div className="account-frame">
      <section className="card login">
        <h1>{title}</h1>
        <p>
          {signup
            ? 'Follow teams, save match reports and keep your upcoming fixtures together.'
            : 'See your teams, saved matches and reminders.'}
        </p>
        <form onSubmit={submit}>
          {signup && (
            <label>
              Name <small>Optional</small>
              <input
                name="name"
                className="field"
                placeholder="Your name"
                maxLength={100}
                autoComplete="name"
              />
            </label>
          )}
          <label>
            Email
            <input
              name="email"
              type="email"
              required
              className="field"
              placeholder="you@example.com"
              maxLength={254}
              autoComplete="username"
              autoCapitalize="off"
              spellCheck={false}
            />
          </label>
          <label>
            Password
            <span className="password-wrap">
              <input
                name="password"
                type={reveal ? 'text' : 'password'}
                required
                minLength={signup ? 8 : 1}
                maxLength={signup ? 72 : 128}
                className="field"
                placeholder={signup ? 'At least 8 characters' : 'Your password'}
                autoComplete={signup ? 'new-password' : 'current-password'}
              />
              <button
                type="button"
                aria-label={reveal ? 'Hide password' : 'Show password'}
                onClick={() => toggle(!reveal)}
              >
                {reveal ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </span>
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="solid" type="submit" disabled={busy || !ready}>
            {busy ? (signup ? 'Creating account…' : 'Signing in…') : title}
            {!busy && <ArrowUpRight size={20} />}
          </button>
        </form>
        <p className="auth-switch">
          {signup ? 'Already have an account?' : 'New to CentrePass?'}{' '}
          <a className="text-link" href={other}>
            {signup ? 'Sign in' : 'Create an account'}
          </a>
        </p>
      </section>
      <p className="caption account-note">
        <ShieldCheck size={17} /> Your email and saved matches stay private.{' '}
        <a href="/about#privacy">Privacy</a>
      </p>
    </div>
  );
}
function SavedMatch({ m, reminder = false }: { m: Fixture; reminder?: boolean }) {
  const { d } = useSite();
  const edition = d.editions.find((x) => x.id === m.edition)!;
  return (
    <div className="saved-match">
      <div className="toolbar">
        <span>{editionTitle(edition)}</span>
        <div className="row-actions">
          {reminder && m.status === 'SCHEDULED' && <Calendar m={m} />}
          <Save type={reminder ? 'reminders' : 'favorites'} id={m.id} mini />
        </div>
      </div>
      <MatchRow m={m} venue />
    </div>
  );
}
export function Settings() {
  const { d, e, user, ready, logIn, go, link, message } = useSite();
  const [busy, setBusy] = useState(false);
  if (!ready && !user)
    return (
      <div className="card">
        <Loading name="your account" />
      </div>
    );
  if (!user)
    return (
      <div className="card account-empty">
        <Empty
          as="h1"
          title="My CentrePass"
          action={
            <a className="solid" href="/auth/signin">
              Sign in <ArrowUpRight size={17} />
            </a>
          }
        >
          Sign in to follow teams, save matches and organise reminders.
        </Empty>
      </div>
    );
  async function logout() {
    setBusy(true);
    try {
      await submitJson('/api/auth/signout', {});
      logIn(null);
      message('Signed out');
      go('/', true);
    } catch (err) {
      message((err as Error).message);
      setBusy(false);
    }
  }
  const teams = d.teams.filter((t) => user.teams.includes(t.id));
  const favorites = d.matches.filter((m) => user.favorites.includes(m.id));
  const reminders = d.matches.filter((m) => user.reminders.includes(m.id)).reverse();
  const next = d.matches.filter((m) => m.status === 'SCHEDULED').at(-1);
  return (
    <div className="stack">
      <div className="toolbar page-heading">
        <div className="user-heading">
          <h1>My CentrePass</h1>
          <p>{[user.name, user.email].filter(Boolean).join(' · ')}</p>
        </div>
        <button className="outline" onClick={logout} disabled={busy}>
          <LogOut size={18} />
          Sign out
        </button>
      </div>
      <section className="card">
        <SectionTitle href={link('teams')} action="Find teams">
          <span className="with-icon">
            <Heart size={22} />
            My teams
          </span>
        </SectionTitle>
        {teams.length ? (
          <div className="saved-teams">
            {teams.map((t) => {
              const options = d.editions.filter((x) =>
                d.entries.some((item) => item.team === t.id && item.edition === x.id),
              );
              const target = options.find((x) => x.id === e.id) ?? options[0];
              if (!target) return null;
              return (
                <div key={t.id}>
                  <a href={teamUrl(t, target)} className="identity">
                    <Badge team={t} size={37} />
                    <span>{t.name}</span>
                  </a>
                  <Save id={t.id} type="teams" mini />
                </div>
              );
            })}
          </div>
        ) : (
          <Empty title="No teams followed">Open a team and select Follow to see it here.</Empty>
        )}
      </section>
      <section className="card">
        <SectionTitle
          href={link('matches', d.editions.find((x) => x.id === next?.edition) ?? e)}
          action="Fixtures"
        >
          <span className="with-icon">
            <Bell size={22} />
            Reminders
          </span>
        </SectionTitle>
        {reminders.length ? (
          <>
            <p className="caption">
              Add a fixture to your calendar for a 30-minute alert. Removing a reminder here leaves any
              downloaded calendar entry in place.
            </p>
            {reminders.map((m) => (
              <SavedMatch m={m} reminder key={m.id} />
            ))}
          </>
        ) : (
          <Empty title="No match reminders">
            Open a fixture and select Remind me. Add it to your calendar to receive an alert.
          </Empty>
        )}
      </section>
      <section className="card">
        <SectionTitle href={link('matches')} action="Matches">
          <span className="with-icon">
            <Star size={22} />
            Saved matches
          </span>
        </SectionTitle>
        {favorites.length ? (
          favorites.map((m) => <SavedMatch m={m} key={m.id} />)
        ) : (
          <Empty title="No saved matches">Use the star on a match to find it here later.</Empty>
        )}
      </section>
    </div>
  );
}
