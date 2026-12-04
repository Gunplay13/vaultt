import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { api, money } from '../api.js';
import Logo from '../components/Logo.jsx';

function Shell({ children }) {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-md space-y-5">
        <Link to="/"><Logo small /></Link>
        {children}
      </div>
    </div>
  );
}

// Sandbox checkout used when PAYMENTS_MODE=mock. No real money moves.
export function MockCheckout() {
  const [q] = useSearchParams();
  const ref = q.get('ref');
  const nav = useNavigate();
  const [p, setP] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/payments/' + ref).then((d) => setP(d.payment)).catch((e) => setError(e.message)); }, [ref]);
  async function finish(outcome) {
    try { await api.post(`/payments/${ref}/mock-complete`, { outcome }); nav('/payment/return?ref=' + ref); }
    catch (e) { setError(e.message); }
  }
  return (
    <Shell>
      <span className="badge bg-amber-100 text-amber-900">Sandbox checkout: no real money</span>
      {p ? (
        <>
          <p className="muted text-sm">Paying <strong>{money(p.amount_minor, p.currency)}</strong> by <strong>{p.method}</strong> (ref {p.ref}).</p>
          <div className="grid grid-cols-2 gap-3">
            <button className="btn-ghost" onClick={() => finish('failed')}>Simulate failure</button>
            <button className="btn-gold" onClick={() => finish('paid')}>Simulate payment</button>
          </div>
        </>
      ) : <p className="muted text-sm">{error || 'Loading…'}</p>}
      {error && p && <p className="text-sm text-red-700">{error}</p>}
    </Shell>
  );
}

// Where every provider sends the customer back. Polls because webhooks can arrive a few seconds late.
export function PaymentReturn() {
  const [q] = useSearchParams();
  const ref = q.get('ref');
  const cancelled = q.get('status') === 'cancelled';
  const [p, setP] = useState(null);
  const [error, setError] = useState('');
  const tries = useRef(0);
  useEffect(() => {
    let timer;
    const poll = async () => {
      try {
        const d = await api.get('/payments/' + ref);
        setP(d.payment);
        if (d.payment.status === 'pending' && !cancelled && ++tries.current < 30) timer = setTimeout(poll, 3000);
      } catch (e) { setError(e.message); }
    };
    poll();
    return () => clearTimeout(timer);
  }, [ref, cancelled]);

  const status = p?.status;
  const title = status === 'paid' ? 'Payment received' : status === 'failed' || status === 'cancelled' || cancelled ? 'Payment not completed' : status === 'review' ? 'Payment under review' : 'Confirming your payment…';
  return (
    <Shell>
      <h1 className="text-xl font-bold" style={{ fontFamily: 'var(--font-display)' }}>{title}</h1>
      {p && <p className="muted text-sm">{money(p.amount_minor, p.currency)} via {p.method} · ref {p.ref}</p>}
      {status === 'pending' && !cancelled && <p className="muted text-sm">This can take a minute for bank, Cash App and Bitcoin payments. You can leave this page; your balance updates once the provider confirms.</p>}
      {status === 'review' && <p className="muted text-sm">The amount received did not match the request, so the custody desk will review it before crediting your account.</p>}
      {error && <p className="text-sm text-red-700">{error}</p>}
      <Link to="/portal" className="btn-dark w-full">Back to my portal</Link>
    </Shell>
  );
}
