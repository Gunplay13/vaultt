import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money, when } from '../api.js';
import { ThemeBar } from '../theme.jsx';
import Logo from '../components/Logo.jsx';
import Ticker from '../components/Ticker.jsx';
import { Status, Table } from '../components/AppShell.jsx';

export default function Reserves() {
  const [data, setData] = useState(null);
  const [vaultFilter, setVaultFilter] = useState('ALL');
  const [metalFilter, setMetalFilter] = useState('ALL');
  const [verifyForm, setVerifyForm] = useState({ hash: '', sig: '' });
  const [verifyResult, setVerifyResult] = useState(null);

  useEffect(() => {
    api.get('/reserves').then(setData).catch(() => {});
  }, []);

  const bars = (data?.barList || []).filter((b) =>
    (vaultFilter === 'ALL' || b.vault === vaultFilter) &&
    (metalFilter === 'ALL' || b.metal === metalFilter)
  );

  async function verifyCert(e) {
    e.preventDefault();
    setVerifyResult(null);
    const d = await api.get(`/certificates/verify?hash=${encodeURIComponent(verifyForm.hash)}&sig=${encodeURIComponent(verifyForm.sig)}`);
    setVerifyResult(d.valid);
  }

  return (
    <div className="min-h-screen">
      <Ticker />
      <header className="border-b border-slate-200 bg-white/95 dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <Link to="/"><Logo small /></Link>
          <div className="flex items-center gap-3">
            <ThemeBar />
            <Link to="/status" className="btn-ghost !py-1.5 text-xs">Status</Link>
            <Link to="/portal" className="btn-gold !py-1.5 text-xs">Portal</Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-8 px-4 py-10 sm:px-6 lg:px-8">
        <div>
          <p className="eyebrow">Independent attestation</p>
          <h1 className="h2">Proof of Reserves &amp; Live Bar List</h1>
          <p className="muted mt-2 max-w-2xl text-sm">
            Every allocated bar and strategic mineral lot is reconciled against its segregated vault compartment and independent quarterly audit.
          </p>
        </div>

        {!data ? <p className="muted">Loading live reserves…</p> : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="card !bg-slate-900 text-white">
                <p className="text-xs text-slate-300">Total verified custody value</p>
                <p className="mt-1 text-2xl font-extrabold text-amber-400">{money(data.totalGbpMinor)}</p>
                <p className="mt-1 text-xs text-slate-400">{data.totalBars} active allocated lot{data.totalBars === 1 ? '' : 's'}</p>
              </div>
              {data.vaults.map((v) => (
                <div key={v.slug} className="card space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-bold text-sm">{v.vaultName}</h2>
                    <Status s={v.auditStatus} />
                  </div>
                  <p className="text-xl font-extrabold">{money(v.totalGbpMinor)}</p>
                  <p className="muted text-xs">{v.barCount} lot{v.barCount === 1 ? '' : 's'} · Auditor: {v.auditorName}</p>
                  <p className="muted text-[11px]">Last audit: {v.lastAuditDate} · Next: {v.nextAuditDate} · Ref: {v.reportRef}</p>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <select className="input !w-auto" value={vaultFilter} onChange={(e) => setVaultFilter(e.target.value)}>
                <option value="ALL">All vaults</option>
                {data.vaults.map((v) => <option key={v.slug} value={v.vaultName}>{v.vaultName}</option>)}
              </select>
              <select className="input !w-auto" value={metalFilter} onChange={(e) => setMetalFilter(e.target.value)}>
                <option value="ALL">All asset classes</option>
                {['gold', 'silver', 'platinum', 'palladium', 'ndoxide'].map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}
              </select>
              <span className="muted text-xs">Updated {when(data.generatedAt)}</span>
            </div>

            <Table head={['Certificate ID', 'Lot / Serial', 'Asset', 'Vault', 'Weight / Units', 'Value', 'Holder ID', 'Status']} empty="No allocated lots match this filter.">
              {bars.map((b) => (
                <tr key={b.id}>
                  <td className="td font-mono text-xs">{b.certificateId || `CERT-${b.id}`}</td>
                  <td className="td font-semibold">{b.lot}</td>
                  <td className="td uppercase text-xs font-bold">{b.metal}</td>
                  <td className="td">{b.vault}</td>
                  <td className="td">{b.qty}</td>
                  <td className="td font-bold">{money(b.valueGbpMinor)}</td>
                  <td className="td font-mono text-xs">{b.holderVaultId}</td>
                  <td className="td"><Status s={b.status} /></td>
                </tr>
              ))}
            </Table>

            <form onSubmit={verifyCert} className="card space-y-3">
              <h2 className="text-lg font-bold">Verify a signed PDF holding certificate</h2>
              <p className="muted text-xs">Paste the SHA-256 payload digest and Ed25519 signature printed on a StoreFront Vault PDF certificate.</p>
              <div className="grid gap-3 md:grid-cols-2">
                <input className="input font-mono text-xs" placeholder="SHA-256 Payload Digest" required value={verifyForm.hash} onChange={(e) => setVerifyForm({ ...verifyForm, hash: e.target.value })} />
                <input className="input font-mono text-xs" placeholder="Ed25519 Digital Signature" required value={verifyForm.sig} onChange={(e) => setVerifyForm({ ...verifyForm, sig: e.target.value })} />
              </div>
              <div className="flex items-center gap-3">
                <button className="btn-dark">Verify signature</button>
                {verifyResult === true && <span className="badge bg-emerald-100 text-emerald-800">Valid cryptographic signature</span>}
                {verifyResult === false && <span className="badge bg-red-100 text-red-800">Invalid signature</span>}
              </div>
            </form>
          </>
        )}
      </main>
    </div>
  );
}
