import { Link } from 'react-router-dom';
import { useAuth } from '../../auth.jsx';
import { ThemeBar } from '../../theme.jsx';
import Logo from '../Logo.jsx';

const SECTIONS = [
  {
    label: 'Control',
    items: [
      ['overview', 'Overview'],
      ['approvals', 'Approvals'],
      ['reconcile', 'Reconcile']
    ]
  },
  {
    label: 'Clients',
    items: [
      ['clients', 'Clients'],
      ['kyc', 'KYC Review'],
      ['activity', 'Activity log']
    ]
  },
  {
    label: 'Money',
    items: [
      ['payments', 'Payments'],
      ['ledger', 'Ledger'],
      ['holdings', 'Holdings'],
      ['releases', 'Releases']
    ]
  },
  {
    label: 'Operations',
    items: [
      ['vaults', 'Vault audits'],
      ['support', 'Support'],
      ['incidents', 'Status incidents'],
      ['inquiries', 'Inquiries']
    ]
  }
];

export default function AdminShell({ tab, setTab, children, pendingApprovals = 0 }) {
  const { user } = useAuth();
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link to="/" className="flex items-center gap-2">
            <Logo small />
            <span className="badge bg-slate-900 text-amber-300 dark:bg-amber-500 dark:text-slate-900">Admin</span>
          </Link>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-slate-500 sm:inline">
              Signed in as <strong>{user?.name}</strong>
            </span>
            <ThemeBar />
            <Link to="/portal" className="btn-ghost !py-1.5 text-xs">Client view</Link>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl gap-6 px-4 py-6 sm:px-6">
        <aside className="hidden w-56 shrink-0 lg:block">
          <nav className="sticky top-6 space-y-6">
            {SECTIONS.map((section) => (
              <div key={section.label}>
                <p className="mb-2 px-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">
                  {section.label}
                </p>
                <ul className="space-y-0.5">
                  {section.items.map(([id, label]) => {
                    const active = tab === id;
                    const badge = id === 'approvals' && pendingApprovals > 0 ? pendingApprovals : null;
                    return (
                      <li key={id}>
                        <button
                          type="button"
                          onClick={() => setTab(id)}
                          className={
                            'flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ' +
                            (active
                              ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-900'
                              : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800')
                          }
                        >
                          <span>{label}</span>
                          {badge && (
                            <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-slate-900">
                              {badge}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>
        </aside>

        <main className="min-w-0 flex-1 space-y-6">
          <div className="lg:hidden">
            <label className="label" htmlFor="admin-tab-select">Section</label>
            <select
              id="admin-tab-select"
              className="input"
              value={tab}
              onChange={(e) => setTab(e.target.value)}
            >
              {SECTIONS.flatMap((section) =>
                section.items.map(([id, label]) => (
                  <option key={id} value={id}>{section.label} · {label}</option>
                ))
              )}
            </select>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
