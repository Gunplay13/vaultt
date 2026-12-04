import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, when } from '../api.js';
import { ThemeBar } from '../theme.jsx';
import Logo from '../components/Logo.jsx';
import { Status } from '../components/AppShell.jsx';

export default function StatusPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = () => api.get('/status').then(setData).catch((e) => setError(e.message));
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white/95 dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/"><Logo small /></Link>
          <div className="flex items-center gap-3">
            <ThemeBar />
            <Link to="/reserves" className="btn-ghost !py-1.5 text-xs">Proof of Reserves</Link>
            <Link to="/portal" className="btn-gold !py-1.5 text-xs">Portal</Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-10">
        <div>
          <p className="eyebrow">System health</p>
          <h1 className="h2">StoreFront Vault Status</h1>
        </div>

        {error && <p className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

        {!data ? <p className="muted">Checking services…</p> : (
          <>
            <div className={'card flex flex-wrap items-center justify-between gap-3 ' + (data.overall === 'operational' ? '!border-emerald-300 !bg-emerald-50 dark:!bg-emerald-950/30' : '!border-amber-300 !bg-amber-50 dark:!bg-amber-950/30')}>
              <div>
                <p className="text-lg font-extrabold">
                  {data.overall === 'operational' ? 'All Systems Operational' : data.overall === 'outage' ? 'Service Disruption Detected' : 'Partial Service Degradation'}
                </p>
                <p className="muted text-xs">Last checked: {when(data.checkedAt)} · Database: {data.database}</p>
              </div>
              <Status s={data.overall} />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {data.components.map((c) => (
                <div key={c.name} className="card flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-bold text-sm">{c.name}</h2>
                    <p className="muted mt-1 text-xs">{c.detail}</p>
                  </div>
                  <Status s={c.status} />
                </div>
              ))}
            </div>

            <div className="space-y-3">
              <h2 className="text-lg font-bold">Recent incidents &amp; maintenance</h2>
              {data.incidents.length === 0 ? (
                <div className="card muted text-sm">No incidents reported.</div>
              ) : (
                data.incidents.map((inc) => (
                  <div key={inc.id} className="card space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-sm">{inc.title}</span>
                      <div className="flex gap-2"><Status s={inc.severity} /><Status s={inc.status} /></div>
                    </div>
                    <p className="muted text-xs">{inc.component} · {when(inc.created_at)}</p>
                    <p className="text-sm">{inc.message}</p>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
