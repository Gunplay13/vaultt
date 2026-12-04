import { useMemo, useState } from 'react';

const envNumber = (name, fallback) => {
  const value = Number(import.meta.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
};

export const FEE_CONFIG = {
  tiers: [
    { label: 'Up to £100,000', upTo: 100000, rate: envNumber('VITE_FEE_RATE_100K', 0.0045) },
    { label: '£100,001 to £500,000', upTo: 500000, rate: envNumber('VITE_FEE_RATE_500K', 0.0035) },
    { label: '£500,001 to £2m', upTo: 2000000, rate: envNumber('VITE_FEE_RATE_2M', 0.0025) },
    { label: '£2m to £10m', upTo: 10000000, rate: envNumber('VITE_FEE_RATE_10M', 0.0018) },
    { label: 'Over £10m (bespoke)', upTo: Infinity, rate: envNumber('VITE_FEE_RATE_BESPOKE', 0.0012) }
  ],
  assets: { gold: ['Gold bars & coins', 1], silver: ['Silver bullion', 1.5], pgm: ['Platinum & palladium', 1.15], minerals: ['Mineral concentrates / rare earths', 2] },
  minAnnual: envNumber('VITE_FEE_MIN_ANNUAL', 250),
  inbound: envNumber('VITE_FEE_INBOUND', 75),
  assay: envNumber('VITE_FEE_ASSAY', 150),
  outbound: envNumber('VITE_FEE_OUTBOUND', 95)
};
const gbp = (n) => '£' + n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function FeeCalculator() {
  const [asset, setAsset] = useState('gold');
  const [value, setValue] = useState(250000);
  const [months, setMonths] = useState(12);
  const [lots, setLots] = useState(1);
  const [inb, setInb] = useState(true), [assay, setAssay] = useState(true), [outb, setOutb] = useState(false);
  const r = useMemo(() => {
    const v = Math.max(Number(value) || 0, 0);
    const tier = FEE_CONFIG.tiers.find((t) => v <= t.upTo);
    const annual = v > 0 ? Math.max(v * tier.rate * FEE_CONFIG.assets[asset][1], FEE_CONFIG.minAnnual) : 0;
    const oneOff = Math.max(lots, 1) * ((inb ? FEE_CONFIG.inbound : 0) + (assay ? FEE_CONFIG.assay : 0) + (outb ? FEE_CONFIG.outbound : 0));
    return { v, annual, oneOff, total: annual * months / 12 + oneOff, eff: v ? annual / v * 100 : 0 };
  }, [asset, value, months, lots, inb, assay, outb]);
  const term = months % 12 === 0 ? `${months / 12} year${months === 12 ? '' : 's'}` : `${months} month${months === 1 ? '' : 's'}`;

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="space-y-5 lg:col-span-5">
        <div className="card !p-0 overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3 font-bold dark:border-slate-700">Annual storage &amp; insurance (gold baseline)</div>
          <table className="w-full text-sm"><tbody className="divide-y divide-slate-100 dark:divide-slate-700">
            {FEE_CONFIG.tiers.map((t) => <tr key={t.label}><td className="px-5 py-2.5">{t.label}</td><td className="px-5 py-2.5 font-bold">{(t.rate * 100).toFixed(2)}%</td></tr>)}
          </tbody></table>
          <p className="muted border-t border-slate-200 px-5 py-3 text-xs dark:border-slate-700">Minimum annual fee {gbp(FEE_CONFIG.minAnnual)}. Excludes VAT where applicable.</p>
        </div>
        <div className="card !p-0 overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3 font-bold dark:border-slate-700">One-off charges</div>
          <table className="w-full text-sm"><tbody className="divide-y divide-slate-100 dark:divide-slate-700">
            <tr><td className="px-5 py-2.5">Inbound handling (per consignment)</td><td className="px-5 py-2.5 font-bold">{gbp(FEE_CONFIG.inbound)}</td></tr>
            <tr><td className="px-5 py-2.5">XRF assay (per lot)</td><td className="px-5 py-2.5 font-bold">{gbp(FEE_CONFIG.assay)}</td></tr>
            <tr><td className="px-5 py-2.5">Outbound handling (per consignment)</td><td className="px-5 py-2.5 font-bold">{gbp(FEE_CONFIG.outbound)}</td></tr>
          </tbody></table>
          <p className="muted border-t border-slate-200 px-5 py-3 text-xs dark:border-slate-700">Armoured delivery is charged at cost, quoted before you confirm.</p>
        </div>
      </div>
      <div className="card space-y-5 lg:col-span-7">
        <h3 className="text-lg font-bold">Custody quote calculator</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="label" htmlFor="fa">Asset type</label><select id="fa" className="input" value={asset} onChange={(e) => setAsset(e.target.value)}>{Object.entries(FEE_CONFIG.assets).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div><label className="label" htmlFor="fv">Estimated value (£)</label><input id="fv" type="number" min="1000" step="1000" className="input" value={value} onChange={(e) => setValue(e.target.value)} /></div>
        </div>
        <input type="range" min="10000" max="5000000" step="5000" value={Math.min(Number(value) || 0, 5000000)} onChange={(e) => setValue(e.target.value)} className="w-full accent-amber-500" aria-label="Value slider" />
        <div><div className="mb-1 flex justify-between text-xs font-semibold"><label htmlFor="fm">Storage duration</label><span>{term}</span></div>
          <input id="fm" type="range" min="1" max="60" value={months} onChange={(e) => setMonths(Number(e.target.value))} className="w-full accent-amber-500" /></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="label" htmlFor="fl">Lots / consignments</label><input id="fl" type="number" min="1" className="input" value={lots} onChange={(e) => setLots(Math.max(1, Math.floor(Number(e.target.value) || 1)))} /></div>
          <div className="space-y-1.5 pt-1 text-xs font-semibold">
            <label className="flex items-center gap-2"><input type="checkbox" checked={inb} onChange={(e) => setInb(e.target.checked)} /> Inbound handling</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={assay} onChange={(e) => setAssay(e.target.checked)} /> XRF assay on intake</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={outb} onChange={(e) => setOutb(e.target.checked)} /> Outbound handling</label>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-900 p-4 text-white"><p className="text-[11px] text-slate-300">Annual custody fee</p><p className="text-xl font-extrabold text-amber-400">{gbp(r.annual)}</p><p className="text-[11px] text-slate-400">{r.eff.toFixed(2)}% p.a. effective</p></div>
          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700"><p className="muted text-[11px]">Monthly equivalent</p><p className="text-xl font-extrabold">{gbp(r.annual / 12)}</p></div>
          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700"><p className="muted text-[11px]">One-off charges</p><p className="text-xl font-extrabold">{gbp(r.oneOff)}</p></div>
        </div>
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-100">
          <p className="text-xs font-semibold">Estimated total over {term}</p><p className="text-2xl font-extrabold">{gbp(r.total)}</p>
        </div>
        <p className="muted text-[11px]">Indicative estimate only, not an offer.</p>
      </div>
    </div>
  );
}
