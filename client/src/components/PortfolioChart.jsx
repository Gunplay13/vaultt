import { useMemo, useState } from 'react';
import { money, when } from '../api.js';

export default function PortfolioChart({ points = [] }) {
  const [range, setRange] = useState('ALL');
  const [hoverIdx, setHoverIdx] = useState(null);

  const filtered = useMemo(() => {
    if (!points.length) return [];
    if (range === 'ALL') return points;
    const days = range === '7D' ? 7 : range === '30D' ? 30 : 90;
    const cutoff = Date.now() - days * 24 * 3600 * 1000;
    const sub = points.filter((p) => new Date(p.recordedAt).getTime() >= cutoff);
    return sub.length ? sub : points.slice(-1);
  }, [points, range]);

  const W = 680;
  const H = 200;
  const PAD = 28;
  const maxVal = Math.max(...filtered.map((p) => p.totalGbpMinor), 100);
  const minVal = 0;

  const coords = filtered.map((p, i) => {
    const x = filtered.length === 1 ? W / 2 : PAD + (i / (filtered.length - 1)) * (W - PAD * 2);
    const y = H - PAD - ((p.totalGbpMinor - minVal) / (maxVal - minVal || 1)) * (H - PAD * 2);
    return { x, y, ...p };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath = coords.length
    ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${H - PAD} L ${coords[0].x.toFixed(1)} ${H - PAD} Z`
    : '';
  const active = hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : coords[coords.length - 1];

  return (
    <div className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="eyebrow">Valuation history</p>
          <h2 className="text-lg font-bold">Portfolio value over time</h2>
        </div>
        <div className="inline-flex overflow-hidden rounded-lg border border-slate-300 text-xs font-semibold dark:border-slate-600">
          {['7D', '30D', '90D', 'ALL'].map((r) => (
            <button key={r} type="button" onClick={() => setRange(r)}
              className={'px-2.5 py-1 ' + (range === r ? 'bg-amber-500 text-slate-900' : 'hover:bg-slate-100 dark:hover:bg-slate-700')}>
              {r}
            </button>
          ))}
        </div>
      </div>

      {active && (
        <div className="flex flex-wrap gap-4 text-xs">
          <span>Total: <strong>{money(active.totalGbpMinor)}</strong></span>
          <span className="muted">Holdings: <strong>{money(active.holdingsGbpMinor)}</strong></span>
          <span className="muted">Cash: <strong>{money(active.cashGbpMinor)}</strong></span>
          <span className="muted">{when(active.recordedAt)}</span>
        </div>
      )}

      <svg viewBox={`0 0 ${W} ${H}`} className="h-48 w-full overflow-visible" role="img" aria-label="Portfolio value chart">
        <defs>
          <linearGradient id="sfvArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <line x1={PAD} y1={H - PAD} x2={W - PAD} y2={H - PAD} stroke="currentColor" strokeOpacity="0.15" />
        <line x1={PAD} y1={PAD} x2={W - PAD} y2={PAD} stroke="currentColor" strokeOpacity="0.08" strokeDasharray="4 4" />
        {areaPath && <path d={areaPath} fill="url(#sfvArea)" />}
        {linePath && <path d={linePath} fill="none" stroke="#f59e0b" strokeWidth="2.5" strokeLinejoin="round" />}
        {coords.map((c, i) => (
          <g key={i} onMouseEnter={() => setHoverIdx(i)} onMouseLeave={() => setHoverIdx(null)}>
            <circle cx={c.x} cy={c.y} r={hoverIdx === i ? 6 : 4} fill="#f59e0b" stroke="#0f172a" strokeWidth="1.5" className="cursor-pointer" />
          </g>
        ))}
      </svg>
    </div>
  );
}
