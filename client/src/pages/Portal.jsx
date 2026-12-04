import { useCallback, useEffect, useRef, useState } from 'react';
import { api, encodeAttachments, money, when } from '../api.js';
import { useAuth } from '../auth.jsx';
import AppShell, { Table, Status } from '../components/AppShell.jsx';
import PaymentFlow from '../components/PaymentFlow.jsx';
import PortfolioChart from '../components/PortfolioChart.jsx';
import OnboardingVideo from '../components/OnboardingVideo.jsx';

const PRESETS = [250, 500, 1000, 2500, 5000, 10000];

export default function Portal() {
  const { user, refreshUser, logoutEverywhere } = useAuth();
  const [tab, setTab] = useState('overview');
  const [data, setData] = useState(null);
  const [history, setHistory] = useState([]);
  const [releases, setReleases] = useState([]);
  const [kycDocs, setKycDocs] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [referrals, setReferrals] = useState(null);
  const [tickets, setTickets] = useState([]);
  const [activeTicket, setActiveTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const messageCursor = useRef(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Fund
  const [currency, setCurrency] = useState('GBP');
  const [custom, setCustom] = useState('');
  const [pending, setPending] = useState(null);

  // Release form
  const [relForm, setRelForm] = useState({ holdingId: '', route: 'uk_insured', destination: '', notes: '', cosignerEmail: '' });
  const [cosignCode, setCosignCode] = useState('');

  // KYC form
  const [kycType, setKycType] = useState('passport');
  const [kycFile, setKycFile] = useState(null);

  // Price alert & Prefs
  const [alertForm, setAlertForm] = useState({ metal: 'gold', direction: 'above', targetGbp: '', channel: 'email' });
  const [prefs, setPrefs] = useState({ phone: user.phone || '', alertEmailEnabled: user.alertEmailEnabled, alertSmsEnabled: user.alertSmsEnabled });

  // 2FA setup
  const [setup2fa, setSetup2fa] = useState(null);
  const [tfaCode, setTfaCode] = useState('');
  const [backupCodes, setBackupCodes] = useState(null);
  const [disablePw, setDisablePw] = useState('');

  // Support
  const [ticketForm, setTicketForm] = useState({ subject: '', category: 'general', message: '' });
  const [replyBody, setReplyBody] = useState('');
  const [ticketFiles, setTicketFiles] = useState([]);
  const [replyFiles, setReplyFiles] = useState([]);
  const [ticketFileInputKey, setTicketFileInputKey] = useState(0);
  const [replyFileInputKey, setReplyFileInputKey] = useState(0);

  const load = useCallback(async () => {
    try {
      const [sum, hist, rel, kyc, pa, ref, tix] = await Promise.all([
        api.get('/me/summary'),
        api.get('/me/portfolio-history'),
        api.get('/releases'),
        api.get('/kyc/documents'),
        api.get('/price-alerts'),
        api.get('/me/referrals'),
        api.get('/support/tickets')
      ]);
      setData(sum);
      setHistory(hist.points || []);
      setReleases(rel.releases || []);
      setKycDocs(kyc.documents || []);
      setAlerts(pa.alerts || []);
      setReferrals(ref);
      setTickets(tix.tickets || []);
    } catch (e) { setError(e.message); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openTicket = useCallback(async (t) => {
    const d = await api.get(`/support/tickets/${t.id}/messages`);
    const nextMessages = d.messages || [];
    messageCursor.current = nextMessages.reduce((latest, message) => Math.max(latest, message.id), 0);
    setActiveTicket(t);
    setMessages(nextMessages);
  }, []);

  useEffect(() => {
    if (tab !== 'support' || !activeTicket) return;
    const stream = api.events(`/support/tickets/${activeTicket.id}/events?after=${messageCursor.current}`);
    stream.onmessage = (event) => {
      try {
        const { message } = JSON.parse(event.data);
        if (!message) return;
        messageCursor.current = Math.max(messageCursor.current, message.id);
        setMessages((current) => current.some((item) => item.id === message.id)
          ? current
          : [...current, message].sort((a, b) => a.id - b.id));
      } catch {
        setError('A live support update could not be read. Reconnect by reopening the ticket.');
      }
    };
    stream.addEventListener('auth-expired', () => {
      stream.close();
      setError('Your session expired. Sign in again to continue support chat.');
    });
    return () => stream.close();
  }, [tab, activeTicket?.id]);

  const tabs = [
    ['overview', 'Overview'],
    ['fund', 'Fund account'],
    ['payments', 'Payments'],
    ['releases', 'Releases'],
    ['kyc', 'Identity (KYC)'],
    ['alerts', 'Alerts & Prefs'],
    ['referrals', 'Referrals'],
    ['security', 'Security (2FA)'],
    ['support', 'Support']
  ];

  const total = data ? data.holdingsGbpMinor + data.cashGbpMinor : 0;
  const threshold = data?.largeReleaseThresholdGbpMinor || 5000000;
  const selectedHolding = (data?.holdings || []).find((h) => String(h.id) === String(relForm.holdingId));
  const needsCosigner = selectedHolding && Number(selectedHolding.value_gbp_minor) >= threshold;

  async function resendVerification() {
    setError(''); setNotice('');
    try {
      const d = await api.post('/auth/resend-verification');
      setNotice(d.devVerificationToken ? `Verification email sent (sandbox token: ${d.devVerificationToken})` : 'Verification email sent.');
    } catch (e) { setError(e.message); }
  }

  async function submitRelease(e) {
    e.preventDefault(); setError(''); setNotice('');
    try {
      await api.post('/releases', { ...relForm, holdingId: Number(relForm.holdingId) });
      setRelForm({ holdingId: '', route: 'uk_insured', destination: '', notes: '', cosignerEmail: '' });
      setNotice('Release request submitted.');
      await load();
    } catch (err) { setError(err.message); }
  }

  async function cosignRelease(id) {
    setError(''); setNotice('');
    try {
      await api.post(`/releases/${id}/cosign`, { code: cosignCode });
      setCosignCode('');
      setNotice('Release co-signed and sent to custody desk.');
      await load();
    } catch (err) { setError(err.message); }
  }

  async function uploadKyc(e) {
    e.preventDefault(); setError(''); setNotice('');
    if (!kycFile) return setError('Choose a file first.');
    try {
      const contentBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(kycFile);
      });
      await api.post('/kyc/documents', {
        docType: kycType,
        filename: kycFile.name,
        mimeType: kycFile.type,
        contentBase64
      });
      setKycFile(null);
      setNotice('Document uploaded for review.');
      await refreshUser();
      await load();
    } catch (err) { setError(err.message); }
  }

  async function savePrefs(e) {
    e.preventDefault(); setError(''); setNotice('');
    try {
      await api.patch('/me/preferences', prefs);
      await refreshUser();
      setNotice('Notification preferences saved.');
    } catch (err) { setError(err.message); }
  }

  async function createPriceAlert(e) {
    e.preventDefault(); setError('');
    try {
      await api.post('/price-alerts', { ...alertForm, targetGbp: Number(alertForm.targetGbp) });
      setAlertForm({ ...alertForm, targetGbp: '' });
      await load();
    } catch (err) { setError(err.message); }
  }

  async function start2fa() {
    setError(''); setBackupCodes(null);
    try { setSetup2fa(await api.post('/auth/2fa/setup')); }
    catch (err) { setError(err.message); }
  }

  async function enable2fa(e) {
    e.preventDefault(); setError('');
    try {
      const d = await api.post('/auth/2fa/enable', { code: tfaCode });
      setBackupCodes(d.backupCodes);
      setSetup2fa(null);
      setTfaCode('');
      await refreshUser();
    } catch (err) { setError(err.message); }
  }

  async function disable2fa(e) {
    e.preventDefault(); setError('');
    try {
      await api.post('/auth/2fa/disable', { password: disablePw });
      setDisablePw('');
      setBackupCodes(null);
      await refreshUser();
      setNotice('Two-factor authentication disabled.');
    } catch (err) { setError(err.message); }
  }

  async function signOutEverywhere() {
    setError('');
    try { await logoutEverywhere(); }
    catch (err) { setError(err.message); }
  }

  async function createTicket(e) {
    e.preventDefault(); setError('');
    try {
      const attachments = await encodeAttachments(ticketFiles);
      const d = await api.post('/support/tickets', { ...ticketForm, attachments });
      setTicketForm({ subject: '', category: 'general', message: '' });
      setTicketFiles([]);
      setTicketFileInputKey((key) => key + 1);
      await load();
      await openTicket(d.ticket);
    } catch (err) { setError(err.message); }
  }

  async function sendReply(e) {
    e.preventDefault(); setError('');
    if (!activeTicket) return;
    try {
      const attachments = await encodeAttachments(replyFiles);
      if (!replyBody.trim() && !attachments.length) return setError('Write a reply or attach a file.');
      await api.post(`/support/tickets/${activeTicket.id}/messages`, { body: replyBody, attachments });
      setReplyBody('');
      setReplyFiles([]);
      setReplyFileInputKey((key) => key + 1);
      await openTicket(activeTicket);
    } catch (err) { setError(err.message); }
  }

  return (
    <AppShell title="Client portal" tabs={tabs} tab={tab} setTab={setTab}>
      {!user.emailVerified && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-100">
          <span>Please verify your email address (<strong>{user.email}</strong>) to receive custody notices.</span>
          <button type="button" className="btn-gold !py-1.5 text-xs" onClick={resendVerification}>Resend verification email</button>
        </div>
      )}
      {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}

      {!data ? <p className="muted">Loading…</p> : (
        <>
          {tab === 'overview' && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="eyebrow">Client overview</p>
                  <h1 className="text-2xl font-bold sm:text-3xl" style={{ fontFamily: 'var(--font-display)' }}>Welcome, {user.name}</h1>
                  <p className="muted text-sm">Vault ID {user.vaultId}{user.company ? ` · ${user.company}` : ''} · KYC: <Status s={user.kycStatus} /> · 2FA: <Status s={user.totpEnabled ? 'active' : 'unverified'} /></p>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="card !bg-slate-900 text-white dark:!bg-slate-950"><p className="text-xs text-slate-300">Total vault valuation</p><p className="mt-1 text-2xl font-extrabold text-amber-400">{money(total)}</p></div>
                <div className="card"><p className="muted text-xs">Allocated holdings</p><p className="mt-1 text-2xl font-extrabold">{data.holdings.length} lot{data.holdings.length === 1 ? '' : 's'}</p></div>
                <div className="card"><p className="muted text-xs">Available settlement cash</p><p className="mt-1 text-2xl font-extrabold text-amber-700 dark:text-amber-400">{money(data.cashGbpMinor)}</p>
                  <button className="mt-2 text-xs font-bold underline" onClick={() => setTab('fund')}>Add funds →</button></div>
              </div>

              <PortfolioChart points={history} />

              <h2 className="text-lg font-bold">Allocated custody holdings</h2>
              <Table head={['Lot', 'Vault', 'Weight / units', 'Value', 'Status', 'Actions']} empty="No holdings yet. Fund your account, then the custody desk will allocate metal to you.">
                {data.holdings.map((h) => (
                  <tr key={h.id}>
                    <td className="td font-semibold">{h.lot}</td>
                    <td className="td">{h.location}</td>
                    <td className="td">{h.qty}</td>
                    <td className="td font-bold">{money(h.value_gbp_minor)}</td>
                    <td className="td"><Status s={h.status} /></td>
                    <td className="td whitespace-nowrap space-x-2">
                      <a href={`/api/holdings/${h.id}/certificate`} className="btn-ghost !px-2.5 !py-1 text-xs">Signed PDF</a>
                      {!['Release Requested', 'Released'].includes(h.status) && (
                        <button type="button" className="btn-gold !px-2.5 !py-1 text-xs" onClick={() => { setRelForm({ ...relForm, holdingId: String(h.id) }); setTab('releases'); }}>
                          Release
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>

              <OnboardingVideo />
            </>
          )}

          {tab === 'fund' && (
            <div className="space-y-5">
              <div><p className="eyebrow">Settlement</p><h1 className="text-2xl font-bold sm:text-3xl" style={{ fontFamily: 'var(--font-display)' }}>Fund your account</h1>
                <p className="muted text-sm">Tap an amount. We will ask you to confirm, then you choose how to pay.</p></div>
              <div className="inline-flex overflow-hidden rounded-lg border border-slate-300 text-sm font-semibold dark:border-slate-600">
                {['GBP', 'USD'].map((c) => <button key={c} onClick={() => setCurrency(c)} className={'px-4 py-2 ' + (currency === c ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : '')}>{c === 'GBP' ? '£ GBP' : '$ USD'}</button>)}
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {PRESETS.map((a) => (
                  <button key={a} onClick={() => setPending(a)} className="card text-center text-xl font-extrabold transition-colors hover:border-amber-500">
                    {currency === 'GBP' ? '£' : '$'}{a.toLocaleString('en-GB')}
                  </button>
                ))}
              </div>
              <form className="card flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); const n = Number(custom); if (n > 0) setPending(n); }}>
                <div className="min-w-40 flex-1"><label className="label" htmlFor="ca">Other amount ({currency})</label><input id="ca" type="number" min="10" step="0.01" className="input" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. 1250.00" /></div>
                <button className="btn-gold">Continue</button>
              </form>
            </div>
          )}

          {tab === 'payments' && (
            <>
              <h1 className="text-2xl font-bold" style={{ fontFamily: 'var(--font-display)' }}>Payments</h1>
              <Table head={['Reference', 'Method', 'Amount', 'Date', 'Status']} empty="No payments yet.">
                {data.payments.map((p) => (
                  <tr key={p.ref}><td className="td font-mono text-xs font-bold">{p.ref}</td><td className="td capitalize">{p.method}</td><td className="td font-bold">{money(p.amount_minor, p.currency)}</td><td className="td">{when(p.created_at)}</td><td className="td"><Status s={p.status} /></td></tr>
                ))}
              </Table>
            </>
          )}

          {tab === 'releases' && (
            <div className="space-y-6">
              <form onSubmit={submitRelease} className="card grid gap-4 md:grid-cols-2">
                <div className="md:col-span-2">
                  <p className="eyebrow">Armoured dispatch &amp; collection</p>
                  <h1 className="text-xl font-bold">Request a metal release</h1>
                  <p className="muted text-xs">Releases valued at {money(threshold)} or more require a second signatory before custody desk approval.</p>
                </div>
                <div><label className="label">Allocated holding</label>
                  <select className="input" required value={relForm.holdingId} onChange={(e) => setRelForm({ ...relForm, holdingId: e.target.value })}>
                    <option value="">Select lot…</option>
                    {data.holdings.filter((h) => !['Release Requested', 'Released'].includes(h.status)).map((h) => (
                      <option key={h.id} value={h.id}>{h.lot} — {money(h.value_gbp_minor)}</option>
                    ))}
                  </select>
                </div>
                <div><label className="label">Release route</label>
                  <select className="input" value={relForm.route} onChange={(e) => setRelForm({ ...relForm, route: e.target.value })}>
                    <option value="collect">Collect at vault</option>
                    <option value="uk_insured">UK insured armoured delivery</option>
                    <option value="international">International insured delivery</option>
                    <option value="liquidate">Sell-back / liquidation</option>
                  </select>
                </div>
                <div><label className="label">Delivery destination / collection branch</label>
                  <input className="input" value={relForm.destination} onChange={(e) => setRelForm({ ...relForm, destination: e.target.value })} placeholder="Address or vault branch" />
                </div>
                <div><label className="label">Notes</label>
                  <input className="input" value={relForm.notes} onChange={(e) => setRelForm({ ...relForm, notes: e.target.value })} placeholder="Preferred window or contact" />
                </div>
                {needsCosigner && (
                  <div className="md:col-span-2 rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-900/20">
                    <label className="label">Second signatory email (required for releases ≥ {money(threshold)})</label>
                    <input type="email" required className="input" value={relForm.cosignerEmail} onChange={(e) => setRelForm({ ...relForm, cosignerEmail: e.target.value })} placeholder="cosigner@company.com" />
                  </div>
                )}
                <div className="md:col-span-2"><button className="btn-gold">Submit release request</button></div>
              </form>

              <Table head={['Ref', 'Lot', 'Route', 'Value', 'Co-signer', 'Status', 'Tracking / Action']} empty="No release requests yet.">
                {releases.map((r) => {
                  const canCosign = r.requires_cosigner && r.status === 'awaiting_cosigner' && r.user_id !== user.id;
                  return (
                    <tr key={r.id}>
                      <td className="td font-mono text-xs font-bold">{r.ref}</td>
                      <td className="td">{r.lot}</td>
                      <td className="td">{r.route}</td>
                      <td className="td font-bold">{money(r.value_gbp_minor)}</td>
                      <td className="td text-xs">{r.requires_cosigner ? (r.cosigner_email || 'Required') : 'Not required'}</td>
                      <td className="td"><Status s={r.status} /></td>
                      <td className="td">
                        {r.tracking_ref && <span className="font-mono text-xs">{r.tracking_ref}</span>}
                        {canCosign && (
                          <div className="flex items-center gap-2">
                            {user.totpEnabled && <input className="input !w-24 !py-1 text-xs font-mono" placeholder="2FA code" value={cosignCode} onChange={(e) => setCosignCode(e.target.value)} />}
                            <button type="button" className="btn-gold !px-3 !py-1 text-xs" onClick={() => cosignRelease(r.id)}>Co-sign</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </Table>
            </div>
          )}

          {tab === 'kyc' && (
            <div className="space-y-6">
              <form onSubmit={uploadKyc} className="card grid gap-4 md:grid-cols-3">
                <div className="md:col-span-3 flex flex-wrap items-center justify-between gap-2">
                  <div><p className="eyebrow">AML &amp; identity checks</p><h1 className="text-xl font-bold">Upload verification documents</h1></div>
                  <Status s={user.kycStatus} />
                </div>
                <div><label className="label">Document type</label>
                  <select className="input" value={kycType} onChange={(e) => setKycType(e.target.value)}>
                    <option value="passport">Passport</option>
                    <option value="driving_licence">Driving Licence</option>
                    <option value="proof_of_address">Proof of Address</option>
                    <option value="corporate_registry">Corporate Registry Extract</option>
                  </select>
                </div>
                <div><label className="label">File (PDF, PNG, JPEG · max 4 MB)</label>
                  <input type="file" accept=".pdf,.png,.jpg,.jpeg" className="input" onChange={(e) => setKycFile(e.target.files?.[0] || null)} />
                </div>
                <div className="flex items-end"><button className="btn-dark w-full">Upload document</button></div>
              </form>

              <Table head={['Type', 'Filename', 'Uploaded', 'Provider', 'Status', 'Notes', '']} empty="No documents uploaded yet.">
                {kycDocs.map((d) => (
                  <tr key={d.id}>
                    <td className="td">{d.doc_type.replace(/_/g, ' ')}</td>
                    <td className="td font-semibold">{d.filename}</td>
                    <td className="td">{when(d.created_at)}</td>
                    <td className="td"><Status s={d.provider_status || 'manual_pending'} /></td>
                    <td className="td"><Status s={d.status} /></td>
                    <td className="td muted text-xs">{d.review_notes || '-'}</td>
                    <td className="td"><a href={`/api/kyc/documents/${d.id}/download`} className="btn-ghost !px-2.5 !py-1 text-xs">Download</a></td>
                  </tr>
                ))}
              </Table>
            </div>
          )}

          {tab === 'alerts' && (
            <div className="space-y-6">
              <form onSubmit={savePrefs} className="card grid gap-4 md:grid-cols-3">
                <h2 className="text-lg font-bold md:col-span-3">Email &amp; SMS alert preferences</h2>
                <div><label className="label">Mobile number (for SMS alerts)</label><input className="input" value={prefs.phone} onChange={(e) => setPrefs({ ...prefs, phone: e.target.value })} placeholder="+447700900123" /></div>
                <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" checked={prefs.alertEmailEnabled} onChange={(e) => setPrefs({ ...prefs, alertEmailEnabled: e.target.checked })} /> Email alerts enabled</label>
                <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" checked={prefs.alertSmsEnabled} onChange={(e) => setPrefs({ ...prefs, alertSmsEnabled: e.target.checked })} /> SMS alerts enabled</label>
                <div className="md:col-span-3"><button className="btn-dark">Save preferences</button></div>
              </form>

              <form onSubmit={createPriceAlert} className="card grid gap-3 md:grid-cols-5">
                <h2 className="text-lg font-bold md:col-span-5">Create a spot price alert</h2>
                <select className="input" value={alertForm.metal} onChange={(e) => setAlertForm({ ...alertForm, metal: e.target.value })}>
                  {['gold', 'silver', 'platinum', 'palladium', 'ndoxide'].map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}
                </select>
                <select className="input" value={alertForm.direction} onChange={(e) => setAlertForm({ ...alertForm, direction: e.target.value })}>
                  <option value="above">Rises above</option>
                  <option value="below">Drops below</option>
                </select>
                <input type="number" step="0.01" min="0.01" required className="input" placeholder="Target GBP (£)" value={alertForm.targetGbp} onChange={(e) => setAlertForm({ ...alertForm, targetGbp: e.target.value })} />
                <select className="input" value={alertForm.channel} onChange={(e) => setAlertForm({ ...alertForm, channel: e.target.value })}>
                  <option value="email">Email</option><option value="sms">SMS</option><option value="both">Email + SMS</option>
                </select>
                <button className="btn-gold">Add alert</button>
              </form>

              <Table head={['Metal', 'Condition', 'Channel', 'Status', '']} empty="No price alerts yet.">
                {alerts.map((a) => (
                  <tr key={a.id}>
                    <td className="td uppercase font-bold">{a.metal}</td>
                    <td className="td">{a.direction} £{Number(a.target_gbp).toFixed(2)}</td>
                    <td className="td">{a.channel}</td>
                    <td className="td"><Status s={a.active ? 'active' : 'dispatched'} /></td>
                    <td className="td"><button type="button" className="btn-ghost !px-2.5 !py-1 text-xs" onClick={() => api.del('/price-alerts/' + a.id).then(load)}>Delete</button></td>
                  </tr>
                ))}
              </Table>

              <h2 className="text-lg font-bold">Recent alert deliveries</h2>
              <Table head={['When', 'Channel', 'Event', 'Message', 'Status']} empty="No alerts sent yet.">
                {(data.notifications || []).map((n) => (
                  <tr key={n.id}><td className="td whitespace-nowrap">{when(n.created_at)}</td><td className="td uppercase text-xs font-bold">{n.channel}</td><td className="td font-mono text-xs">{n.event_type}</td><td className="td text-xs">{n.body}</td><td className="td"><Status s={n.status} /></td></tr>
                ))}
              </Table>
            </div>
          )}

          {tab === 'referrals' && referrals && (
            <div className="space-y-6">
              <div className="card space-y-3">
                <p className="eyebrow">Client referral programme</p>
                <h1 className="text-xl font-bold">Share your referral link</h1>
                <p className="muted text-sm">Your referral code: <strong className="font-mono">{referrals.referralCode}</strong></p>
                <div className="flex flex-wrap gap-2">
                  <input readOnly className="input flex-1 font-mono text-xs" value={referrals.referralLink} />
                  <button type="button" className="btn-gold" onClick={() => { navigator.clipboard?.writeText(referrals.referralLink); setNotice('Referral link copied.'); }}>Copy link</button>
                </div>
              </div>
              <Table head={['Referred Client', 'Vault ID', 'Status', 'Reward', 'Joined']} empty="No referrals yet.">
                {referrals.referrals.map((r) => (
                  <tr key={r.id}><td className="td font-semibold">{r.referred_name}</td><td className="td font-mono text-xs">{r.referred_vault_id}</td><td className="td"><Status s={r.status} /></td><td className="td font-bold">{money(r.reward_gbp_minor)}</td><td className="td">{when(r.created_at)}</td></tr>
                ))}
              </Table>
            </div>
          )}

          {tab === 'security' && (
            <div className="card space-y-5">
              <div>
                <p className="eyebrow">Account protection</p>
                <h1 className="text-xl font-bold">Two-factor authentication (TOTP)</h1>
                <p className="muted text-sm">Current status: <Status s={user.totpEnabled ? 'active' : 'unverified'} /></p>
              </div>
              {!user.totpEnabled && !setup2fa && (
                <button type="button" className="btn-gold" onClick={start2fa}>Set up 2FA</button>
              )}
              {setup2fa && (
                <form onSubmit={enable2fa} className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                  <p className="text-sm font-semibold">Add this secret key to your authenticator app (Google Authenticator, 1Password, Authy):</p>
                  <p className="rounded-lg bg-slate-100 p-2 font-mono text-sm font-bold dark:bg-slate-900">{setup2fa.secret}</p>
                  <p className="muted break-all text-xs">URI: {setup2fa.otpauthUri}</p>
                  <div className="flex flex-wrap gap-2">
                    <input className="input !w-40 font-mono text-center" required placeholder="6-digit code" value={tfaCode} onChange={(e) => setTfaCode(e.target.value)} />
                    <button className="btn-gold">Verify &amp; enable 2FA</button>
                  </div>
                </form>
              )}
              {backupCodes && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-100">
                  <p className="font-bold text-sm">Save these one-time backup recovery codes:</p>
                  <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-xs sm:grid-cols-4">{backupCodes.map((c) => <span key={c}>{c}</span>)}</div>
                </div>
              )}
              {user.totpEnabled && (
                <form onSubmit={disable2fa} className="flex flex-wrap items-end gap-3 border-t border-slate-200 pt-4 dark:border-slate-700">
                  <div><label className="label">Confirm password to disable 2FA</label><input type="password" required className="input" value={disablePw} onChange={(e) => setDisablePw(e.target.value)} /></div>
                  <button className="btn-ghost">Disable 2FA</button>
                </form>
              )}
              <div className="border-t border-slate-200 pt-4 dark:border-slate-700">
                <button type="button" className="btn-ghost" onClick={signOutEverywhere}>Sign out everywhere</button>
              </div>
            </div>
          )}

          {tab === 'support' && (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-5">
                <form onSubmit={createTicket} className="card space-y-3">
                  <h2 className="text-lg font-bold">New support conversation</h2>
                  <input className="input" required placeholder="Subject" value={ticketForm.subject} onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })} />
                  <select className="input" value={ticketForm.category} onChange={(e) => setTicketForm({ ...ticketForm, category: e.target.value })}>
                    <option value="general">General custody</option><option value="payments">Payments &amp; settlement</option><option value="releases">Release &amp; dispatch</option><option value="kyc">Identity / KYC</option>
                  </select>
                  <textarea rows={3} className="input" required placeholder="How can our custody desk help?" value={ticketForm.message} onChange={(e) => setTicketForm({ ...ticketForm, message: e.target.value })} />
                  <div>
                    <label className="label" htmlFor="support-ticket-files">Attachments (PDF, PNG, JPEG; up to 3 files, 4 MB total)</label>
                    <input key={ticketFileInputKey} id="support-ticket-files" type="file" multiple accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" className="input" onChange={(e) => setTicketFiles(Array.from(e.target.files || []))} />
                  </div>
                  <button className="btn-gold w-full">Start chat</button>
                </form>
                <div className="card space-y-2">
                  <h3 className="font-bold text-sm">Your conversations</h3>
                  {tickets.length === 0 ? <p className="muted text-xs">No support threads yet.</p> : tickets.map((t) => (
                    <button key={t.id} type="button" onClick={() => openTicket(t)} className={'w-full rounded-xl border p-3 text-left text-xs ' + (activeTicket?.id === t.id ? 'border-amber-500 bg-amber-50 dark:bg-amber-900/20' : 'border-slate-200 dark:border-slate-700')}>
                      <div className="flex items-center justify-between"><span className="font-bold">{t.subject}</span><Status s={t.status} /></div>
                      <p className="muted mt-1 font-mono">{t.ref}</p>
                    </button>
                  ))}
                </div>
              </div>
              <div className="card flex min-h-80 flex-col justify-between space-y-4 lg:col-span-7">
                {!activeTicket ? <p className="muted text-sm">Select a conversation or start a new one.</p> : (
                  <>
                    <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-700">
                      <div><h2 className="font-bold">{activeTicket.subject}</h2><p className="muted font-mono text-xs">{activeTicket.ref}</p></div>
                      <Status s={activeTicket.status} />
                    </div>
                    <div className="max-h-72 flex-1 space-y-2 overflow-y-auto pr-1">
                      {messages.map((m) => (
                        <div key={m.id} className={'rounded-xl p-3 text-sm ' + (m.sender_role === 'admin' ? 'bg-slate-900 text-white' : 'bg-slate-100 dark:bg-slate-900/60')}>
                          <div className="mb-1 flex justify-between text-[11px] opacity-75"><span>{m.sender_name} ({m.sender_role})</span><span>{when(m.created_at)}</span></div>
                          <p>{m.body}</p>
                          {(m.attachments || []).map((attachment) => (
                            <a key={attachment.id} className="mt-2 block text-xs font-semibold underline" href={`/api/support/attachments/${attachment.id}/download`}>
                              {attachment.filename} · {(attachment.size_bytes / 1024).toFixed(0)} KB
                            </a>
                          ))}
                        </div>
                      ))}
                    </div>
                    <form onSubmit={sendReply} className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-700">
                      <div className="flex gap-2">
                        <input className="input flex-1" placeholder="Write a reply…" value={replyBody} onChange={(e) => setReplyBody(e.target.value)} />
                        <button className="btn-gold">Send</button>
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
        </>
      )}
      {pending && <PaymentFlow amount={pending} currency={currency} onClose={() => { setPending(null); load(); }} />}
    </AppShell>
  );
}
