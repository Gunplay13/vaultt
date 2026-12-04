import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { ThemeBar } from '../theme.jsx';
import Logo from './Logo.jsx';

export default function AppShell({ title, tabs, tab, setTab, children }) {
  const { user, logout, welcome, dismissWelcome } = useAuth();
  const isAdmin = user.role === 'admin';
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link to="/"><Logo small /></Link>
          <div className="flex flex-wrap items-center gap-3">
            <Link to="/reserves" className="hidden text-xs font-semibold hover:text-amber-600 sm:inline">Reserves</Link>
            <Link to="/status" className="hidden text-xs font-semibold hover:text-amber-600 sm:inline">Status</Link>
            <ThemeBar />
            <span className="hidden text-sm sm:inline"><strong>{user.name}</strong> <span className="muted">· {user.vaultId}</span></span>
            <button className="btn-ghost !py-1.5 text-xs" onClick={logout}>Sign out</button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1.5 overflow-x-auto px-4 pb-2" aria-label={title}>
          {tabs.map(([id, label]) => (
            <button key={id} onClick={() => setTab(id)} aria-current={tab === id ? 'page' : undefined}
              className={'shrink-0 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ' + (tab === id ? 'bg-amber-500 text-slate-900' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800')}>
              {label}
            </button>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        {welcome && (
          <div role="status" className="flex items-start justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-amber-950 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-100">
            <div>
              <p className="text-lg font-bold" style={{ fontFamily: 'var(--font-display)' }}>Welcome, {user.name}{isAdmin ? ' (Administrator)' : ''}</p>
              <p className="text-sm">{isAdmin ? 'You are signed in to the treasury and custody control panel.' : `Your Vault ID is ${user.vaultId}. Fund your account, then track every payment and holding here.`}</p>
            </div>
            <button onClick={dismissWelcome} className="text-sm font-bold" aria-label="Dismiss welcome message">✕</button>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}

export function Table({ head, children, empty }) {
  const rows = Array.isArray(children) ? children : [children];
  return (
    <div className="card overflow-x-auto !p-0">
      <table className="w-full text-left">
        <thead className="border-b border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/50"><tr>{head.map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">{children}</tbody>
      </table>
      {empty && rows.filter(Boolean).length === 0 && <p className="muted p-6 text-center text-sm">{empty}</p>}
    </div>
  );
}

const COLORS = {
  paid: 'bg-emerald-100 text-emerald-800',
  active: 'bg-emerald-100 text-emerald-800',
  verified: 'bg-emerald-100 text-emerald-800',
  approved: 'bg-emerald-100 text-emerald-800',
  dispatched: 'bg-emerald-100 text-emerald-800',
  resolved: 'bg-emerald-100 text-emerald-800',
  operational: 'bg-emerald-100 text-emerald-800',
  qualified: 'bg-emerald-100 text-emerald-800',
  cosigned: 'bg-sky-100 text-sky-800',
  pending: 'bg-amber-100 text-amber-900',
  awaiting_cosigner: 'bg-amber-100 text-amber-900',
  awaiting_client: 'bg-amber-100 text-amber-900',
  open: 'bg-amber-100 text-amber-900',
  scheduled: 'bg-amber-100 text-amber-900',
  degraded: 'bg-amber-100 text-amber-900',
  maintenance: 'bg-sky-100 text-sky-800',
  signed_up: 'bg-slate-200 text-slate-800',
  unverified: 'bg-slate-200 text-slate-700',
  cancelled: 'bg-slate-200 text-slate-700',
  review: 'bg-orange-100 text-orange-900',
  attention: 'bg-orange-100 text-orange-900',
  failed: 'bg-red-100 text-red-800',
  rejected: 'bg-red-100 text-red-800',
  suspended: 'bg-red-100 text-red-800',
  outage: 'bg-red-100 text-red-800'
};
export const Status = ({ s }) => <span className={'badge ' + (COLORS[s] || 'bg-emerald-100 text-emerald-800')}>{String(s || '').replace(/_/g, ' ')}</span>;
