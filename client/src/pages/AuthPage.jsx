import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { ThemeBar } from '../theme.jsx';
import Logo from '../components/Logo.jsx';

export default function AuthPage({ mode }) {
  const { user, login, login2fa, register } = useAuth();
  const nav = useNavigate();
  const [q] = useSearchParams();
  const signup = mode === 'signup';
  const [f, setF] = useState({
    name: '',
    email: '',
    password: '',
    accountType: 'Individual Private Client',
    company: '',
    referralCode: q.get('ref') || '',
    identifier: ''
  });
  const [challengeToken, setChallengeToken] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  if (user) return <Navigate to={user.role === 'admin' && user.totpEnabled ? '/admin' : '/portal'} replace />;

  async function submit(e) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      if (challengeToken) {
        const u = await login2fa(challengeToken, totpCode);
        nav(u.role === 'admin' && u.totpEnabled ? '/admin' : '/portal', { replace: true });
        return;
      }
      if (signup) {
        const res = await register({
          name: f.name,
          email: f.email,
          password: f.password,
          accountType: f.accountType,
          company: f.company,
          referralCode: f.referralCode
        });
        nav(res.user.role === 'admin' && res.user.totpEnabled ? '/admin' : '/portal', { replace: true });
      } else {
        const res = await login(f.identifier, f.password);
        if (res.requires2fa) {
          setChallengeToken(res.challengeToken);
        } else {
          nav(res.user.role === 'admin' && res.user.totpEnabled ? '/admin' : '/portal', { replace: true });
        }
      }
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <div className="flex items-center justify-between p-4">
        <Link to="/"><Logo small /></Link>
        <ThemeBar />
      </div>
      <div className="flex flex-1 items-center justify-center p-4">
        <form onSubmit={submit} className="card w-full max-w-md space-y-4">
          <h1 className="text-2xl font-bold" style={{ fontFamily: 'var(--font-display)' }}>
            {challengeToken ? 'Two-factor authentication' : signup ? 'Create your vault account' : 'Log in to your portal'}
          </h1>

          {challengeToken ? (
            <>
              <p className="muted text-sm">Enter the 6-digit code from your authenticator app or a backup recovery code.</p>
              <div>
                <label className="label" htmlFor="tfa">Authentication code</label>
                <input id="tfa" className="input font-mono text-center text-lg tracking-widest" required autoFocus value={totpCode} onChange={(e) => setTotpCode(e.target.value)} placeholder="000000" />
              </div>
              <button type="button" className="text-xs underline" onClick={() => { setChallengeToken(''); setTotpCode(''); }}>← Back to password</button>
            </>
          ) : signup ? (
            <>
              <div><label className="label" htmlFor="at">Account type</label>
                <select id="at" className="input" value={f.accountType} onChange={set('accountType')}>
                  <option>Individual Private Client</option><option>Corporate / SME</option>
                </select></div>
              <div><label className="label" htmlFor="nm">Full name</label><input id="nm" className="input" required value={f.name} onChange={set('name')} autoComplete="name" /></div>
              {f.accountType === 'Corporate / SME' && <div><label className="label" htmlFor="co">Company name</label><input id="co" className="input" value={f.company} onChange={set('company')} /></div>}
              <div><label className="label" htmlFor="em">Email</label><input id="em" type="email" className="input" required value={f.email} onChange={set('email')} autoComplete="email" /></div>
              <div><label className="label" htmlFor="pw">Password (min 8 characters)</label><input id="pw" type="password" minLength={8} className="input" required value={f.password} onChange={set('password')} autoComplete="new-password" /></div>
              <div><label className="label" htmlFor="rc">Referral code (optional)</label><input id="rc" className="input font-mono text-xs" value={f.referralCode} onChange={set('referralCode')} placeholder="REF-XXXXXX" /></div>
            </>
          ) : (
            <>
              <div><label className="label" htmlFor="id">Email or Vault ID</label><input id="id" className="input" required value={f.identifier} onChange={set('identifier')} autoComplete="username" /></div>
              <div><label className="label" htmlFor="pw2">Password</label><input id="pw2" type="password" className="input" required value={f.password} onChange={set('password')} autoComplete="current-password" /></div>
              <div className="text-right"><Link className="text-xs font-semibold underline" to="/forgot-password">Forgot password?</Link></div>
            </>
          )}

          {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-sm font-medium text-red-800">{error}</p>}
          <button className="btn-gold w-full" disabled={busy}>{busy ? 'Please wait…' : challengeToken ? 'Verify & log in' : signup ? 'Create account' : 'Log in'}</button>
          {!challengeToken && (
            <p className="muted text-center text-sm">
              {signup ? <>Already registered? <Link className="font-semibold underline" to="/login">Log in</Link></> : <>New here? <Link className="font-semibold underline" to="/signup">Create an account</Link></>}
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
