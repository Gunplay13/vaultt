import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ThemeBar } from '../theme.jsx';
import Logo from '../components/Logo.jsx';

function AuthShell({ title, children }) {
  return (
    <div className="flex min-h-screen flex-col">
      <div className="flex items-center justify-between p-4">
        <Link to="/"><Logo small /></Link>
        <ThemeBar />
      </div>
      <div className="flex flex-1 items-center justify-center p-4">
        <div className="card w-full max-w-md space-y-4">
          <h1 className="text-2xl font-bold" style={{ fontFamily: 'var(--font-display)' }}>{title}</h1>
          {children}
        </div>
      </div>
    </div>
  );
}

export function VerifyEmailPage() {
  const [q] = useSearchParams();
  const { refreshUser } = useAuth();
  const [token, setToken] = useState(q.get('token') || '');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  async function verify(tok) {
    setBusy(true); setMsg(null);
    try {
      await api.post('/auth/verify-email', { token: tok });
      await refreshUser();
      setMsg({ ok: true, text: 'Your email address is now verified.' });
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const t = q.get('token');
    if (t) verify(t);
  }, []);

  return (
    <AuthShell title="Verify your email">
      <form onSubmit={(e) => { e.preventDefault(); verify(token); }} className="space-y-4">
        <div>
          <label className="label" htmlFor="vt">Verification token</label>
          <input id="vt" className="input font-mono text-xs" required value={token} onChange={(e) => setToken(e.target.value)} />
        </div>
        <button className="btn-gold w-full" disabled={busy}>{busy ? 'Verifying…' : 'Verify email'}</button>
      </form>
      {msg && <p className={'rounded-xl border px-3 py-2 text-sm ' + (msg.ok ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-red-300 bg-red-50 text-red-800')}>{msg.text}</p>}
      <Link to="/portal" className="btn-ghost w-full">Go to portal</Link>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  const [devToken, setDevToken] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault(); setBusy(true); setMsg('');
    try {
      const d = await api.post('/auth/forgot-password', { email });
      setMsg(d.message);
      if (d.devResetToken) setDevToken(d.devResetToken);
    } catch (err) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Reset your password">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="fp">Account email</label>
          <input id="fp" type="email" className="input" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <button className="btn-gold w-full" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
      </form>
      {msg && <p className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{msg}</p>}
      {devToken && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
          Sandbox reset link: <Link className="font-bold underline" to={`/reset-password?token=${devToken}`}>Continue to reset password</Link>
        </div>
      )}
      <p className="muted text-center text-sm"><Link className="underline" to="/login">Back to log in</Link></p>
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const [q] = useSearchParams();
  const [token, setToken] = useState(q.get('token') || '');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      await api.post('/auth/reset-password', { token, password });
      setMsg({ ok: true, text: 'Password updated. You can now log in.' });
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Choose a new password">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="rt">Reset token</label>
          <input id="rt" className="input font-mono text-xs" required value={token} onChange={(e) => setToken(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="np">New password (min 8 characters)</label>
          <input id="np" type="password" minLength={8} className="input" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <button className="btn-gold w-full" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button>
      </form>
      {msg && <p className={'rounded-xl border px-3 py-2 text-sm ' + (msg.ok ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-red-300 bg-red-50 text-red-800')}>{msg.text}</p>}
      <Link to="/login" className="btn-dark w-full">Log in</Link>
    </AuthShell>
  );
}
