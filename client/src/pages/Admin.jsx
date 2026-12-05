import { useCallback, useEffect, useState } from 'react';
import { api, encodeAttachments, money, when } from '../api.js';
import { useAuth } from '../auth.jsx';
import AppShell, { Table, Status } from '../components/AppShell.jsx';

const VAULTS = ['London Mayfair Vault', 'City of London Vault', 'Birmingham Midlands Facility'];

export default function Admin() {
  const { user } = useAuth();
  const [tab, setTab] = useState('overview');
  const [d, setD] = useState({});
  const [error, setError] = useState('');
  const [filterUser, setFilterUser] = useState('');
  const [form, setForm] = useState({ userId: '', lot: '', metal: 'gold', location: VAULTS[0], qty: '', valueGbp: '', deductFromCash: false });
  const [activeTicket, setActiveTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [replyBody, setReplyBody] = useState('');
  const [replyFiles, setReplyFiles] = useState([]);
  const [replyFileInputKey, setReplyFileInputKey] = useState(0);
  const [incForm, setIncForm] = useState({ component: 'API & Client Portal', title: '', severity: 'degraded', message: '' });

  const load = useCallback(async () => {
    try {
      const [summary, users, payments, holdings, releases, kyc, vaults, tickets, incidents, activity, inquiries] = await Promise.all([
        api.get('/admin/summary'), api.get('/admin/users'), api.get('/admin/payments'),
        api.get('/admin/holdings'), api.get('/admin/releases'), api.get('/admin/kyc'),
        api.get('/admin/vaults'), api.get('/admin/support/tickets'), api.get('/admin/incidents'),
        api.get('/admin/activity' + (filterUser ? `?userId=${filterUser}` : '')), api.get('/admin/inquiries')
      ]);
      setD({
        summary, users: users.users, payments: payments.payments, holdings: holdings.holdings,
        releases: releases.releases, kyc: kyc.documents, vaults: vaults.vaults,
        tickets: tickets.tickets, incidents: incidents.incidents,
        activity: activity.activity, inquiries: inquiries.inquiries
      });
    } catch (e) { setError(e.message); }
  }, [filterUser]);
  useEffect(() => { load(); }, [load]);

  const act = (fn) => async () => { setError(''); try { await fn(); await load(); } catch (e) { setError(e.message); } };
  const clients = (d.users || []).filter((u) => u.role === 'user');
  const s = d.summary;
  const tabs = [
    ['overview', 'Overview'], ['users', 'Clients'], ['payments', 'Payments'],
    ['holdings', 'Holdings'], ['releases', 'Releases'], ['kyc', 'KYC Review'],
    ['vaults', 'Vault Audits'], ['support', 'Support'], ['incidents', 'Status'],
    ['activity', 'Activity'], ['inquiries', 'Inquiries']
  ];

  async function allocate(e) {
    e.preventDefault(); setError('');
    try { await api.post('/admin/holdings', { ...form, userId: Number(form.userId) }); setForm({ ...form, lot: '', qty: '', valueGbp: '' }); await load(); }
    catch (err) { setError(err.message); }
  }

  async function openTicket(t) {
    setActiveTicket(t);
    const res = await api.get(`/admin/support/tickets/${t.id}/messages`);
    setMessages(res.messages || []);
  }

  async function sendReply(e) {
    e.preventDefault();
    if (!activeTicket) return;
    setError('');
    try {
      const attachments = await encodeAttachments(replyFiles);
      if (!replyBody.trim() && !attachments.length) return setError('Write a reply or attach a file.');
      await api.post(`/admin/support/tickets/${activeTicket.id}/messages`, { body: replyBody, attachments });
      setReplyBody('');
      setReplyFiles([]);
      setReplyFileInputKey((key) => key + 1);
      await openTicket(activeTicket);
      await load();
    } catch (err) { setError(err.message); }
  }

  async function createIncident(e) {
    e.preventDefault();
    await api.post('/admin/incidents', incForm);
    setIncForm({ component: 'API & Client Portal', title: '', severity: 'degraded', message: '' });
    await load();
  }

  return (
    <AppShell title="Admin" tabs={tabs} tab={tab} setTab={setTab}>
      <div>
        <p className="eyebrow">Treasury &amp; custody control</p>
        <h1 className="text-2xl font-bold sm:text-3xl" style={{ fontFamily: 'var(--font-display)' }}>Welcome, {user.name}</h1>
      </div>
      {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-sm font-medium text-red-800">{error}</p>}
      {!s ? <p className="muted">Loading…</p> : (
        <>
          {tab === 'overview' && (
            <>
              {s.mode === 'mock' && <p className="badge bg-amber-100 text-amber-900">Payments are in sandbox mode: no real money moves.</p>}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ['Clients', s.clients], ['Suspended', s.suspended], ['Open payments', s.pendingPayments],
                  ['Pending releases', s.pendingReleases], ['Pending KYC', s.pendingKyc], ['Open support', s.openTickets],
                  ['Funds received', money(s.paidGbpMinor)], ['Holdings value', money(s.holdingsGbpMinor)]
                ].map(([k, v]) => (
                  <div key={k} className="card"><p className="muted text-xs">{k}</p><p className="mt-1 text-2xl font-extrabold">{v}</p></div>
                ))}
              </div>
            </>
          )}

          {tab === 'users' && (
            <Table head={['Client', 'Vault ID', 'Email', 'KYC', '2FA', 'Cash', 'Status', '']} empty="No clients yet.">
              {clients.map((u) => (
                <tr key={u.id}>
                  <td className="td font-semibold">{u.name}{u.company && <span className="muted block text-xs">{u.company}</span>}</td>
                  <td className="td font-mono text-xs">{u.vaultId}</td>
                  <td className="td">{u.email}</td>
                  <td className="td"><Status s={u.kycStatus} /></td>
                  <td className="td"><Status s={u.totpEnabled ? 'active' : 'unverified'} /></td>
                  <td className="td">{money(u.cashGbpMinor)}</td>
                  <td className="td"><Status s={u.status} /></td>
                  <td className="td whitespace-nowrap">
                    <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={act(() => api.patch('/admin/users/' + u.id, { status: u.status === 'active' ? 'suspended' : 'active' }))}>{u.status === 'active' ? 'Suspend' : 'Reactivate'}</button>{' '}
                    <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => { setFilterUser(String(u.id)); setTab('activity'); }}>Activity</button>
                  </td>
                </tr>
              ))}
            </Table>
          )}

          {tab === 'payments' && (
            <Table head={['Ref', 'Client', 'Method', 'Amount', 'Date', 'Status', '']} empty="No payments yet.">
              {d.payments.map((p) => (
                <tr key={p.ref}><td className="td font-mono text-xs font-bold">{p.ref}</td><td className="td">{p.user_name}<span className="muted block text-xs">{p.vault_id}</span></td><td className="td capitalize">{p.method}</td><td className="td font-bold">{money(p.amount_minor, p.currency)}</td><td className="td">{when(p.created_at)}</td><td className="td"><Status s={p.status} /></td>
                  <td className="td whitespace-nowrap">{['pending', 'review'].includes(p.status) && <>
                    {s.mode === 'mock' && <button className="btn-gold !px-3 !py-1.5 text-xs" onClick={act(() => api.post(`/admin/payments/${p.ref}/approve`))}>Approve</button>}{' '}
                    <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={act(() => api.post(`/admin/payments/${p.ref}/reject`))}>Reject</button></>}</td></tr>
              ))}
            </Table>
          )}

          {tab === 'holdings' && (
            <div className="space-y-6">
              <form onSubmit={allocate} className="card grid gap-3 md:grid-cols-6">
                <h2 className="text-lg font-bold md:col-span-6">Allocate a lot to a client</h2>
                <div className="md:col-span-2"><label className="label">Client</label>
                  <select className="input" required value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })}><option value="">Select…</option>{clients.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.vaultId})</option>)}</select></div>
                <div className="md:col-span-2"><label className="label">Asset &amp; serial description</label><input className="input" required value={form.lot} onChange={(e) => setForm({ ...form, lot: e.target.value })} placeholder="1kg LBMA gold bar (#0001)" /></div>
                <div className="md:col-span-2"><label className="label">Metal</label>
                  <select className="input" value={form.metal} onChange={(e) => setForm({ ...form, metal: e.target.value })}>{['gold', 'silver', 'platinum', 'palladium', 'ndoxide'].map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}</select></div>
                <div className="md:col-span-2"><label className="label">Vault</label><select className="input" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })}>{VAULTS.map((v) => <option key={v}>{v}</option>)}</select></div>
                <div className="md:col-span-2"><label className="label">Weight / units</label><input className="input" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} placeholder="1.00 kg (999.9)" /></div>
                <div className="md:col-span-2"><label className="label">Value (GBP £)</label><input className="input" type="number" min="1" step="0.01" required value={form.valueGbp} onChange={(e) => setForm({ ...form, valueGbp: e.target.value })} /></div>
                <label className="flex items-center gap-2 text-sm md:col-span-4"><input type="checkbox" checked={form.deductFromCash} onChange={(e) => setForm({ ...form, deductFromCash: e.target.checked })} /> Deduct this value from the client's settlement cash</label>
                <button className="btn-dark md:col-span-2">Allocate lot</button>
              </form>
              <Table head={['Client', 'Lot', 'Vault', 'Value', 'Status', '']} empty="No holdings yet.">
                {d.holdings.map((h) => (
                  <tr key={h.id}><td className="td">{h.user_name}<span className="muted block text-xs">{h.vault_id}</span></td><td className="td font-semibold">{h.lot}</td><td className="td">{h.location}</td><td className="td font-bold">{money(h.value_gbp_minor)}</td>
                    <td className="td"><select className="input !w-auto !py-1.5" value={h.status} onChange={(e) => act(() => api.patch('/admin/holdings/' + h.id, { status: e.target.value }))()}>
                      {['Allocated & Insured', 'Intake Registered (Assay)', 'Release Requested', 'Released'].concat([h.status]).filter((v, i, a) => a.indexOf(v) === i).map((v) => <option key={v}>{v}</option>)}</select></td>
                    <td className="td"><button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => confirm('Remove this holding?') && act(() => api.del('/admin/holdings/' + h.id))()}>Remove</button></td></tr>
                ))}
              </Table>
            </div>
          )}

          {tab === 'releases' && (
            <Table head={['Ref', 'Client', 'Lot', 'Route', 'Value', 'Co-signer', 'Status', '']} empty="No release requests.">
              {(d.releases || []).map((r) => (
                <tr key={r.id}>
                  <td className="td font-mono text-xs font-bold">{r.ref}</td>
                  <td className="td">{r.owner_name}<span className="muted block text-xs">{r.owner_vault_id}</span></td>
                  <td className="td">{r.lot}</td>
                  <td className="td">{r.route}</td>
                  <td className="td font-bold">{money(r.value_gbp_minor)}</td>
                  <td className="td text-xs">{r.requires_cosigner ? r.cosigner_email : 'N/A'}</td>
                  <td className="td"><Status s={r.status} /></td>
                  <td className="td whitespace-nowrap space-x-1">
                    {['pending', 'cosigned'].includes(r.status) && <button className="btn-ghost !px-2.5 !py-1 text-xs" onClick={act(() => api.post(`/admin/releases/${r.id}/approve`))}>Approve</button>}
                    {['pending', 'cosigned', 'approved'].includes(r.status) && <button className="btn-gold !px-2.5 !py-1 text-xs" onClick={act(() => api.post(`/admin/releases/${r.id}/dispatch`))}>Dispatch</button>}
                    {!['dispatched', 'rejected'].includes(r.status) && <button className="btn-ghost !px-2.5 !py-1 text-xs" onClick={act(() => api.post(`/admin/releases/${r.id}/reject`))}>Reject</button>}
                  </td>
                </tr>
              ))}
            </Table>
          )}

          {tab === 'kyc' && (
            <Table head={['Client', 'Type', 'File', 'Uploaded', 'Provider', 'Status', 'Actions']} empty="No KYC documents submitted.">
              {(d.kyc || []).map((doc) => (
                <tr key={doc.id}>
                  <td className="td">{doc.user_name}<span className="muted block text-xs">{doc.vault_id}</span></td>
                  <td className="td">{doc.doc_type.replace(/_/g, ' ')}</td>
                  <td className="td font-semibold">{doc.filename}</td>
                  <td className="td">{when(doc.created_at)}</td>
                  <td className="td"><Status s={doc.provider_status || 'manual_pending'} /><span className="muted block text-xs">{doc.provider_ref || '-'}</span></td>
                  <td className="td"><Status s={doc.status} /></td>
                  <td className="td whitespace-nowrap space-x-1">
                    <a href={`/api/admin/kyc/${doc.id}/download`} className="btn-ghost !px-2.5 !py-1 text-xs">View</a>
                    {doc.status === 'pending' && <>
                      <button className="btn-gold !px-2.5 !py-1 text-xs" onClick={act(() => api.patch(`/admin/kyc/${doc.id}`, { status: 'approved' }))}>Approve</button>
                      <button className="btn-ghost !px-2.5 !py-1 text-xs" onClick={act(() => api.patch(`/admin/kyc/${doc.id}`, { status: 'rejected', reviewNotes: 'Please upload a clearer document.' }))}>Reject</button>
                    </>}
                  </td>
                </tr>
              ))}
            </Table>
          )}

          {tab === 'vaults' && (
            <div className="grid gap-4 md:grid-cols-3">
              {(d.vaults || []).map((v) => (
                <div key={v.slug} className="card space-y-3">
                  <div className="flex items-center justify-between"><h2 className="font-bold">{v.vault_name}</h2><Status s={v.audit_status} /></div>
                  <p className="muted text-xs">Auditor: {v.auditor_name}</p>
                  <p className="muted text-xs">Last: {v.last_audit_date} · Next: {v.next_audit_date}</p>
                  <p className="text-xs">{v.notes}</p>
                  <select className="input !py-1.5 text-xs" value={v.audit_status} onChange={(e) => act(() => api.patch(`/admin/vaults/${v.slug}`, { auditStatus: e.target.value }))()}>
                    <option value="verified">verified</option><option value="scheduled">scheduled</option><option value="attention">attention</option>
                  </select>
                </div>
              ))}
            </div>
          )}

          {tab === 'support' && (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="card space-y-2 lg:col-span-5">
                <h2 className="font-bold">Client support threads</h2>
                {(d.tickets || []).map((t) => (
                  <button key={t.id} type="button" onClick={() => openTicket(t)} className={'w-full rounded-xl border p-3 text-left text-xs ' + (activeTicket?.id === t.id ? 'border-amber-500 bg-amber-50 dark:bg-amber-900/20' : 'border-slate-200 dark:border-slate-700')}>
                    <div className="flex items-center justify-between"><span className="font-bold">{t.subject}</span><Status s={t.status} /></div>
                    <p className="muted mt-1">{t.user_name} ({t.vault_id}) · {t.ref}</p>
                  </button>
                ))}
              </div>
              <div className="card flex min-h-80 flex-col justify-between space-y-4 lg:col-span-7">
                {!activeTicket ? <p className="muted text-sm">Select a support thread.</p> : (
                  <>
                    <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-700">
                      <div><h3 className="font-bold">{activeTicket.subject}</h3><p className="muted text-xs">{activeTicket.user_name} · {activeTicket.ref}</p></div>
                      <button type="button" className="btn-ghost !py-1 text-xs" onClick={act(() => api.patch(`/admin/support/tickets/${activeTicket.id}`, { status: 'resolved' }))}>Mark resolved</button>
                    </div>
                    <div className="max-h-72 flex-1 space-y-2 overflow-y-auto">
                      {messages.map((m) => (
                        <div key={m.id} className={'rounded-xl p-3 text-sm ' + (m.sender_role === 'admin' ? 'bg-slate-900 text-white' : 'bg-slate-100 dark:bg-slate-900/60')}>
                          <div className="mb-1 flex justify-between text-[11px] opacity-75"><span>{m.sender_name}</span><span>{when(m.created_at)}</span></div>
                          <p>{m.body}</p>
                          {(m.attachments || []).map((attachment) => (
                            <a key={attachment.id} className="mt-2 block text-xs font-semibold underline" href={`/api/admin/support/attachments/${attachment.id}/download`}>
                              {attachment.filename} · {(attachment.size_bytes / 1024).toFixed(0)} KB
                            </a>
                          ))}
                        </div>
                      ))}
                    </div>
                    <form onSubmit={sendReply} className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-700">
                      <div className="flex gap-2">
                        <input className="input flex-1" placeholder="Reply as custody desk…" value={replyBody} onChange={(e) => setReplyBody(e.target.value)} />
                        <button className="btn-gold">Reply</button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input key={replyFileInputKey} type="file" multiple accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" className="input flex-1 text-xs" aria-label="Attach files" onChange={(e) => setReplyFiles(Array.from(e.target.files || []))} />
                        <span className="muted text-xs">PDF / PNG / JPEG · up to 3 files, 4 MB total</span>
                      </div>
                    </form>
                  </>
                )}
              </div>
            </div>
          )}

          {tab === 'incidents' && (
            <div className="space-y-6">
              <form onSubmit={createIncident} className="card grid gap-3 md:grid-cols-3">
                <h2 className="text-lg font-bold md:col-span-3">Post public status incident</h2>
                <input className="input" required placeholder="Component" value={incForm.component} onChange={(e) => setIncForm({ ...incForm, component: e.target.value })} />
                <input className="input" required placeholder="Incident title" value={incForm.title} onChange={(e) => setIncForm({ ...incForm, title: e.target.value })} />
                <select className="input" value={incForm.severity} onChange={(e) => setIncForm({ ...incForm, severity: e.target.value })}>
                  <option value="degraded">degraded</option><option value="maintenance">maintenance</option><option value="outage">outage</option>
                </select>
                <input className="input md:col-span-2" required placeholder="Status update message" value={incForm.message} onChange={(e) => setIncForm({ ...incForm, message: e.target.value })} />
                <button className="btn-dark">Post incident</button>
              </form>
              <Table head={['Component', 'Title', 'Severity', 'Status', '']} empty="No incidents.">
                {(d.incidents || []).map((inc) => (
                  <tr key={inc.id}><td className="td">{inc.component}</td><td className="td font-semibold">{inc.title}</td><td className="td"><Status s={inc.severity} /></td><td className="td"><Status s={inc.status} /></td>
                    <td className="td">{inc.status !== 'resolved' && <button className="btn-gold !px-2.5 !py-1 text-xs" onClick={act(() => api.patch(`/admin/incidents/${inc.id}`, { status: 'resolved' }))}>Resolve</button>}</td></tr>
                ))}
              </Table>
            </div>
          )}

          {tab === 'activity' && (
            <>
              <div className="flex items-center gap-3"><h2 className="text-lg font-bold">Activity log</h2>
                <select className="input !w-auto" value={filterUser} onChange={(e) => setFilterUser(e.target.value)}><option value="">All users</option>{(d.users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
              <Table head={['When', 'User', 'Actor', 'Action', 'Details', 'IP']} empty="No activity.">
                {d.activity.map((a) => <tr key={a.id}><td className="td whitespace-nowrap">{when(a.created_at)}</td><td className="td">{a.user_name || '-'}</td><td className="td text-xs">{a.actor}</td><td className="td font-mono text-xs font-bold">{a.action}</td><td className="td muted">{a.details}</td><td className="td text-xs">{a.ip}</td></tr>)}
              </Table>
            </>
          )}

          {tab === 'inquiries' && (
            <Table head={['When', 'Name', 'Email', 'Phone', 'Message']} empty="No inquiries yet.">
              {d.inquiries.map((i) => <tr key={i.id}><td className="td whitespace-nowrap">{when(i.created_at)}</td><td className="td font-semibold">{i.name}</td><td className="td">{i.email}</td><td className="td">{i.phone}</td><td className="td muted">{i.message}</td></tr>)}
            </Table>
          )}
        </>import { useCallback, useEffect, useState } from 'react';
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
      )}
    </AppShell>
  );
}
