import { useEffect, useState } from 'react';
import { api, money } from '../api.js';

const ICONS = { card: '💳', cashapp: '$', paypal: 'P', bitcoin: '₿' };

// Step 1: "Make a payment of X?" Yes / No.  Step 2: choose a method.  Step 3: redirect to checkout.
export default function PaymentFlow({ amount, currency, onClose }) {
  const [step, setStep] = useState('confirm');
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => { api.get('/payments/methods').then(setCfg).catch((e) => setError(e.message)); }, []);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  async function pay(method) {
    setError(''); setBusy(method);
    try {
      const { url } = await api.post('/payments', { amount, currency, method });
      window.location.href = url;
    } catch (e) { setError(e.message); setBusy(''); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4" role="dialog" aria-modal="true">
      <div className="card w-full max-w-md space-y-5 shadow-2xl">
        {step === 'confirm' && (
          <>
            <h2 className="text-xl font-bold" style={{ fontFamily: 'var(--font-display)' }}>Make a payment?</h2>
            <p className="muted text-sm">Would you like to pay <strong className="text-slate-900 dark:text-white">{money(amount * 100, currency)}</strong> into your vault account?</p>
            <div className="grid grid-cols-2 gap-3">
              <button type="button" className="btn-ghost" onClick={onClose}>No</button>
              <button type="button" className="btn-gold" onClick={() => setStep('method')}>Yes</button>
            </div>
          </>
        )}
        {step === 'method' && (
          <>
            <div>
              <h2 className="text-xl font-bold" style={{ fontFamily: 'var(--font-display)' }}>Choose how to pay</h2>
              <p className="muted mt-1 text-sm">Amount: <strong>{money(amount * 100, currency)}</strong>{cfg?.mode === 'mock' && <span className="badge ml-2 bg-amber-100 text-amber-900">Sandbox: no real money</span>}</p>
            </div>
            <div className="space-y-2.5">
              {(cfg?.methods || []).map((m) => {
                const ok = m.currencies.includes(currency);
                return (
                  <button key={m.id} type="button" disabled={!ok || !!busy} onClick={() => pay(m.id)}
                    className="flex w-full items-center gap-3 rounded-xl border border-slate-300 p-3.5 text-left transition-colors hover:border-amber-500 disabled:opacity-50 dark:border-slate-600">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 font-bold text-amber-400">{ICONS[m.id]}</span>
                    <span className="flex-1 text-sm font-semibold">{m.label}{!ok && <span className="block text-xs font-normal text-slate-500">Available in {m.currencies.join(' / ')} only</span>}</span>
                    <span className="text-xs text-slate-500">{busy === m.id ? 'Opening…' : '→'}</span>
                  </button>
                );
              })}
            </div>
            {m_bitcoin_note(cfg)}
            {error && <p className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-sm font-medium text-red-800" role="alert">{error}</p>}
            <button type="button" className="btn-ghost w-full" disabled={!!busy} onClick={onClose}>Cancel</button>
          </>
        )}
      </div>
    </div>
  );
}

const m_bitcoin_note = (cfg) => cfg ? (
  <p className="text-xs text-slate-500">Bitcoin and Cash App payments cannot be reversed once sent. Check the amount before you confirm.</p>
) : null;
