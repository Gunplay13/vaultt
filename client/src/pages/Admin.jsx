import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import AdminShell from '../components/admin/AdminShell.jsx';
import StatCard from '../components/admin/StatCard.jsx';

const VALID_TABS = new Set([
  'overview', 'approvals', 'reconcile',
  'clients', 'kyc', 'activity',
  'payments', 'ledger', 'holdings', 'releases',
  'vaults', 'support', 'incidents', 'inquiries'
]);

function ComingSoon({ tab }) {
  return (
    <div className="card">
      <p className="eyebrow">Phase B</p>
      <h2 className="h2 !text-2xl">The “{tab}” tab is under construction.</h2>
      <p className="muted mt-2 text-sm">
        The shell, sidebar, and Overview are live. The other tabs will arrive in the next message —
        this page is a placeholder so you can verify the layout first.
      </p>
    </div>
  );
}

export default function Admin() {
  const [tab, setTabState] = useState(() => {
    const saved = typeof window !== 'undefined' ? window.location.hash.replace('#', '') : '';
    return VALID_TABS.has(saved) ? saved : 'overview';
  });
  const setTab = (next) => {
    setTabState(next);
    if (typeof window !== 'undefined') window.location.hash = next;
  };

  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [summary, approvals] = await Promise.all([
        api.get('/admin/summary'),
        api.get('/admin/approvals?status=pending').catch(() => ({ approvals: [] }))
      ]);
      setData({ summary, pendingApprovals: approvals.approvals?.length || 0 });
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <AdminShell tab={tab} setTab={setTab} pendingApprovals={data?.pendingApprovals || 0}>
      {error && (
        <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
          {error}
        </p>
      )}

      {tab === 'overview' && (
        <>
          <div>
            <p className="eyebrow">Treasury &amp; custody control</p>
            <h1 className="h2 !text-2xl">Overview</h1>
          </div>
          {!data ? (
            <p className="muted">Loading…</p>
          ) : (
            <>
              {data.summary.mode === 'mock' && (
                <p className="badge bg-amber-100 text-amber-900">
                  Payments are in sandbox mode: no real money moves.
                </p>
              )}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard label="Clients" value={data.summary.clients} />
                <StatCard label="Suspended" value={data.summary.suspended} />
                <StatCard label="Open payments" value={data.summary.pendingPayments} />
                <StatCard label="Pending releases" value={data.summary.pendingReleases} />
                <StatCard label="Pending KYC" value={data.summary.pendingKyc} />
                <StatCard label="Open support" value={data.summary.openTickets} />
                <StatCard label="Funds received" value={data.summary.paidGbpMinor} hint="in minor units (pence)" />
                <StatCard label="Holdings value" value={data.summary.holdingsGbpMinor} hint="in minor units (pence)" />
              </div>
              <div className="card">
                <p className="eyebrow">Next up</p>
                <p className="muted text-sm">
                  Phase B2 fills in the 11 existing tabs. Phase B3 adds the new <strong>Approvals</strong>, <strong>Ledger</strong>, and <strong>Reconcile</strong> tabs.
                </p>
              </div>
            </>
          )}
        </>
      )}

      {tab === 'approvals' && <ComingSoon tab="Approvals" />}
      {tab === 'reconcile' && <ComingSoon tab="Reconcile" />}
      {tab === 'clients' && <ComingSoon tab="Clients" />}
      {tab === 'kyc' && <ComingSoon tab="KYC Review" />}
      {tab === 'activity' && <ComingSoon tab="Activity log" />}
      {tab === 'payments' && <ComingSoon tab="Payments" />}
      {tab === 'ledger' && <ComingSoon tab="Ledger" />}
      {tab === 'holdings' && <ComingSoon tab="Holdings" />}
      {tab === 'releases' && <ComingSoon tab="Releases" />}
      {tab === 'vaults' && <ComingSoon tab="Vault audits" />}
      {tab === 'support' && <ComingSoon tab="Support" />}
      {tab === 'incidents' && <ComingSoon tab="Status incidents" />}
      {tab === 'inquiries' && <ComingSoon tab="Inquiries" />}
    </AdminShell>
  );
}