import { useEffect, useState } from 'react';
import { api } from '../api.js';

const RATE = 1.27; // display-only GBP→USD; keep in step with USD_PER_GBP on the server

export default function Ticker() {
  const [d, setD] = useState(null);
  const [cur, setCur] = useState('GBP');
  useEffect(() => {
    const load = () => api.get('/prices').then(setD).catch(() => {});
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, []);
  if (!d) return null;
  const sym = cur === 'USD' ? '$' : '£';
  const stale = d.live && d.updated && Date.now() - new Date(d.updated).getTime() > 10 * 60 * 1000;
  const label = d.live ? (stale ? 'Delayed' : 'Live') + ' · ' + new Date(d.updated).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : 'Indicative · not live';
  return (
    <div className="bg-[#080D1A] text-xs text-slate-300">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {Object.values(d.prices).map((p) => (
            <span key={p.label}>{p.label}: <strong className="text-white">{sym}{(cur === 'USD' ? p.gbp * RATE : p.gbp).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>/{p.unit}</span>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <span className={'text-[10px] font-bold uppercase tracking-wide ' + (d.live && !stale ? 'text-emerald-300' : 'text-amber-300')}>{label}</span>
          <div className="flex overflow-hidden rounded-md border border-slate-700">
            {['GBP', 'USD'].map((c) => <button key={c} onClick={() => setCur(c)} className={'px-2 py-0.5 text-[11px] font-bold ' + (cur === c ? 'bg-amber-400 text-slate-900' : '')}>{c === 'GBP' ? '£' : '$'}</button>)}
          </div>
        </div>
      </div>
    </div>
  );
}
