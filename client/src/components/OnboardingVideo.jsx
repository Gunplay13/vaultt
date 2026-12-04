import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Portal onboarding walkthrough.
 * Four motion scenes (pure SVG + CSS, no extra dependencies) that auto-advance
 * with a story-style progress bar. Starts when scrolled into view, pauses on
 * hover/focus, and respects prefers-reduced-motion (manual navigation only).
 * Keyboard: ← / → change step, Space toggles play.
 */

const STEP_SECONDS = 5;

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const STEPS = [
  {
    tab: 'Overview',
    title: 'Segregated UK custody',
    body: 'StoreFront Vault provides segregated UK bullion and strategic mineral custody, held in your name and never pooled.',
    points: ['Allocated bars', 'Fully insured', 'Independently audited'],
    transcript: 'StoreFront Vault provides segregated UK bullion and strategic mineral custody.'
  },
  {
    tab: 'Verify & fund',
    title: 'Get set up in minutes',
    body: 'Verify your email, enable 2FA, upload identity documents, then fund your account in GBP or USD.',
    points: ['Email + 2FA', 'ID check', 'GBP or USD'],
    transcript: 'Verify your email, enable 2FA, upload identity documents, and fund in GBP or USD.'
  },
  {
    tab: 'Track reserves',
    title: 'Watch it grow, verify it live',
    body: 'Follow your portfolio value, set price alerts, and check live Proof of Reserves bar-lists at any time.',
    points: ['Value chart', 'Price alerts', 'Proof of Reserves'],
    transcript: 'Track your portfolio value chart, price alerts, and live Proof of Reserves bar-lists.'
  },
  {
    tab: 'Certify & release',
    title: 'Certificates and release',
    body: 'Download signed PDF holding certificates, and request collection or insured armoured dispatch when you are ready.',
    points: ['Signed PDFs', 'Collection', 'Armoured dispatch'],
    transcript: 'Download signed PDF holding certificates and request collection or insured armoured dispatch.'
  }
];

/* ---------- small helpers ---------- */

function useCountUp(to, ms = 1600, delay = 500) {
  const [v, setV] = useState(() => (reducedMotion() ? to : 0));
  useEffect(() => {
    if (reducedMotion()) { setV(to); return undefined; }
    let raf;
    const t0 = performance.now() + delay;
    const tick = (t) => {
      const p = Math.min(1, Math.max(0, (t - t0) / ms));
      setV(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, ms, delay]);
  return v;
}

const d = (s) => ({ '--d': `${s}s` });

function Check({ delay }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" pathLength="1" strokeDasharray="1" stroke="#0F172A" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="ob-draw" style={d(delay)} />
    </svg>
  );
}

/* ---------- scenes ---------- */

function SceneOverview() {
  const chips = [
    ['Segregated', 'left-0 top-[14%]', 1.4],
    ['Insured', 'right-0 top-[40%]', 1.7],
    ['Audited', 'left-[4%] bottom-[10%]', 2.0]
  ];
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[290px]" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <span key={i} className="ob-ring absolute inset-[18%] rounded-full border border-amber-400/50" style={{ animationDelay: `${i * 1.1}s` }} />
      ))}
      <div className="absolute inset-[14%] rounded-full bg-amber-500/10 blur-2xl" />
      <svg viewBox="0 0 48 48" className="ob-float absolute inset-[12%] h-[76%] w-[76%]" fill="none">
        <path d="M24 3L41 10.5V23.5C41 34.2 33.7 41.8 24 45C14.3 41.8 7 34.2 7 23.5V10.5L24 3Z" fill="#0B1120" className="ob-fade" style={d(0.6)} />
        <path d="M24 3L41 10.5V23.5C41 34.2 33.7 41.8 24 45C14.3 41.8 7 34.2 7 23.5V10.5L24 3Z" pathLength="1" strokeDasharray="1" stroke="#F59E0B" strokeWidth="1.8" strokeLinejoin="round" className="ob-draw" style={{ ...d(0), '--t': '1.4s' }} />
        <polygon points="24,14.5 32.5,24 24,33.5 15.5,24" fill="#F59E0B" className="ob-pop" style={d(1.0)} />
        <circle cx="24" cy="24" r="2.6" fill="#0F172A" className="ob-pop" style={d(1.3)} />
      </svg>
      {chips.map(([label, pos, delay]) => (
        <span key={label} className={`absolute ${pos}`}>
          <span className="ob-rise block" style={d(delay)}>
            <span className="ob-float-sm flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900/90 px-3 py-1.5 text-[11px] font-semibold text-slate-100 shadow-lg backdrop-blur" style={{ animationDelay: `${delay}s` }}>
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />{label}
            </span>
          </span>
        </span>
      ))}
    </div>
  );
}

function SceneVerify() {
  const rows = [
    ['Email verified', 'Done'],
    ['Two-factor enabled', 'Authenticator'],
    ['Identity documents', 'Approved'],
    ['Account funded', null]
  ];
  return (
    <div className="mx-auto w-full max-w-[320px] space-y-2.5" aria-hidden="true">
      {rows.map(([label, status], i) => {
        const t = 0.2 + i * 0.85;
        return (
          <div key={label} className="ob-rise flex items-center gap-3 rounded-xl border border-slate-700/80 bg-slate-900/80 px-3.5 py-3 shadow-lg backdrop-blur" style={d(t)}>
            <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-600">
              <span className="ob-pop absolute inset-0 rounded-full bg-amber-400" style={d(t + 0.3)} />
              <span className="relative"><Check delay={t + 0.45} /></span>
            </span>
            <span className="flex-1 text-sm font-semibold text-slate-100">{label}</span>
            {status ? (
              <span className="text-[11px] font-medium text-slate-400">{status}</span>
            ) : (
              <span className="ob-pop rounded-full bg-amber-400 px-2.5 py-0.5 text-xs font-extrabold text-slate-900" style={d(t + 0.6)}>£5,000</span>
            )}
          </div>
        );
      })}
      <div className="ob-rise pt-1" style={d(3.7)}>
        <div className="mb-1 flex justify-between text-[11px] font-semibold text-slate-400"><span>Account ready</span><span className="text-amber-400">100%</span></div>
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
          <div className="ob-fill h-full origin-left rounded-full bg-gradient-to-r from-amber-500 to-amber-300" style={{ ...d(3.7), '--t': '1s' }} />
        </div>
      </div>
    </div>
  );
}

function SceneTrack() {
  const value = useCountUp(48250, 1700, 500);
  const line = 'M0,104 C28,100 46,84 78,88 S128,62 160,58 S212,64 240,38 S292,28 320,12';
  const bars = [['Gold bars', 82, 'from-amber-500 to-amber-300'], ['Silver', 61, 'from-slate-400 to-slate-200'], ['Minerals', 38, 'from-emerald-500 to-emerald-300']];
  return (
    <div className="mx-auto w-full max-w-[340px] space-y-3" aria-hidden="true">
      <div className="ob-rise rounded-2xl border border-slate-700/80 bg-slate-900/80 p-4 shadow-lg backdrop-blur" style={d(0.1)}>
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Portfolio value</p>
            <p className="font-extrabold tabular-nums text-white text-2xl" style={{ fontFamily: 'var(--font-display)' }}>£{value.toLocaleString('en-GB')}</p>
          </div>
          <span className="ob-pop rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300" style={d(1.6)}>▲ 2.4%</span>
        </div>
        <svg viewBox="0 0 320 120" className="mt-2 h-24 w-full overflow-visible" fill="none">
          <defs>
            <linearGradient id="ob-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#F59E0B" stopOpacity=".35" />
              <stop offset="1" stopColor="#F59E0B" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[30, 60, 90].map((y) => <line key={y} x1="0" x2="320" y1={y} y2={y} stroke="#334155" strokeDasharray="3 5" opacity=".6" />)}
          <path d={`${line} L320,120 L0,120 Z`} fill="url(#ob-area)" className="ob-fade" style={d(1.1)} />
          <path d={line} pathLength="1" strokeDasharray="1" stroke="#F59E0B" strokeWidth="2.5" strokeLinecap="round" className="ob-draw" style={{ ...d(0.4), '--t': '1.8s' }} />
          <circle cx="320" cy="12" r="10" fill="#F59E0B" className="ob-ring-dot" />
          <circle cx="320" cy="12" r="4.5" fill="#FDE68A" className="ob-pop" style={d(2.1)} />
        </svg>
      </div>
      <div className="ob-rise rounded-2xl border border-slate-700/80 bg-slate-900/80 p-4 shadow-lg backdrop-blur" style={d(0.9)}>
        <div className="mb-2.5 flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Proof of Reserves</p>
          <span className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-300"><span className="ob-blink h-1.5 w-1.5 rounded-full bg-emerald-400" />Live</span>
        </div>
        <div className="space-y-2">
          {bars.map(([label, pct, grad], i) => (
            <div key={label} className="flex items-center gap-3 text-xs">
              <span className="w-16 shrink-0 font-medium text-slate-300">{label}</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
                <span className={`ob-fill block h-full origin-left rounded-full bg-gradient-to-r ${grad}`} style={{ width: `${pct}%`, ...d(1.3 + i * 0.25), '--t': '1.1s' }} />
              </span>
              <span className="w-8 text-right font-semibold tabular-nums text-slate-400">{pct}%</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function SceneRelease() {
  return (
    <div className="mx-auto w-full max-w-[320px] space-y-4" aria-hidden="true">
      <div className="ob-rise relative rounded-2xl bg-slate-100 p-4 pr-5 text-slate-900 shadow-2xl" style={{ ...d(0.1), transform: 'rotate(-1.5deg)' }}>
        <div className="flex items-center justify-between">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-slate-500">Holding certificate</p>
          <span className="ob-pop rounded-md bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-amber-400" style={d(1.9)}>PDF</span>
        </div>
        <p className="mt-1 text-base font-extrabold" style={{ fontFamily: 'var(--font-display)' }}>1 kg Gold Bar · Lot 0427</p>
        <div className="mt-3 space-y-2">
          {[100, 86, 94, 58].map((w, i) => (
            <div key={i} className="ob-fill h-1.5 origin-left rounded-full bg-slate-300" style={{ width: `${w}%`, ...d(0.5 + i * 0.15), '--t': '0.7s' }} />
          ))}
        </div>
        <div className="mt-4 flex items-end justify-between">
          <div className="space-y-1">
            <svg viewBox="0 0 120 28" className="h-7 w-28" fill="none">
              <path d="M2 20 C 12 4, 18 4, 22 16 S 34 26, 40 10 S 56 6, 60 18 S 80 22, 90 12 L118 14" pathLength="1" strokeDasharray="1" stroke="#0F172A" strokeWidth="2" strokeLinecap="round" className="ob-draw" style={{ ...d(1.0), '--t': '1.2s' }} />
            </svg>
            <p className="text-[10px] font-semibold text-slate-500">Digitally signed</p>
          </div>
          <span className="ob-stamp flex h-14 w-14 items-center justify-center rounded-full border-[3px] border-amber-500 bg-amber-100 text-amber-600 shadow-md" style={d(2.2)}>
            <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
        </div>
      </div>

      <div className="ob-rise" style={d(2.8)}>
        <div className="mb-2 flex justify-between text-[11px] font-semibold text-slate-400"><span>Vault</span><span>You</span></div>
        <div className="relative h-8">
          <div className="absolute left-0 right-0 top-1/2 border-t-2 border-dashed border-slate-600" />
          <span className="absolute left-0 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-slate-500" />
          <span className="absolute right-0 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-emerald-400" />
          <span className="ob-travel absolute top-1/2 -translate-y-1/2" style={d(3.0)}>
            <span className="flex h-6 w-9 items-center justify-center rounded-md bg-amber-400 text-[9px] font-extrabold tracking-wider text-slate-900 shadow-[0_0_18px_rgba(245,158,11,.6)]">SAFE</span>
          </span>
        </div>
        <div className="mt-3 flex gap-2 text-[11px] font-semibold">
          <span className="rounded-full border border-slate-600 px-2.5 py-1 text-slate-300">Collection</span>
          <span className="rounded-full bg-amber-400 px-2.5 py-1 text-slate-900">Insured dispatch</span>
        </div>
      </div>
    </div>
  );
}

const SCENES = [SceneOverview, SceneVerify, SceneTrack, SceneRelease];

/* ---------- component ---------- */

export default function OnboardingVideo() {
  const rootRef = useRef(null);
  const [step, setStep] = useState(0);
  const [userPlay, setUserPlay] = useState(() => !reducedMotion());
  const [inView, setInView] = useState(false);
  const [hold, setHold] = useState(false);
  const [done, setDone] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setInView(true); return undefined; }
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting && e.intersectionRatio > 0.4), { threshold: [0, 0.4, 0.8] });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const playing = userPlay && inView && !hold && !done;

  const go = useCallback((i) => { setStep((i + STEPS.length) % STEPS.length); setDone(false); }, []);
  const next = () => {
    if (step < STEPS.length - 1) setStep(step + 1);
    else { setDone(true); setUserPlay(false); }
  };
  const toggle = () => {
    if (done) { setStep(0); setDone(false); setUserPlay(true); } else setUserPlay((v) => !v);
  };

  const onKey = (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); go(step + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(step - 1); }
    else if (e.key === ' ' && e.target === e.currentTarget) { e.preventDefault(); toggle(); }
  };

  const S = STEPS[step];
  const Scene = SCENES[step];

  return (
    <div ref={rootRef} className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="eyebrow">Getting started</p>
          <h2 className="text-lg font-bold">Portal onboarding walkthrough</h2>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-ghost !px-3 !py-1.5 text-xs" onClick={toggle} aria-label={done ? 'Replay walkthrough' : playing || userPlay ? 'Pause walkthrough' : 'Play walkthrough'}>
            {done ? '↻ Replay' : userPlay ? '❚❚ Pause' : '▶ Play'}
          </button>
          <button type="button" className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => setShowTranscript((v) => !v)} aria-expanded={showTranscript}>
            {showTranscript ? 'Hide transcript' : 'Show transcript'}
          </button>
        </div>
      </div>

      <div
        className="ob-stage relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 text-slate-100 outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        tabIndex={0}
        role="group"
        aria-roledescription="carousel"
        aria-label="Portal onboarding walkthrough"
        onKeyDown={onKey}
        onMouseEnter={() => setHold(true)}
        onMouseLeave={() => setHold(false)}
      >
        <div className="ob-grid pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-amber-500/15 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-32 -left-16 h-72 w-72 rounded-full bg-sky-500/10 blur-3xl" aria-hidden="true" />

        <div key={step} className="ob-enter relative grid min-h-[380px] items-center gap-8 p-6 sm:p-8 md:grid-cols-2 md:gap-10 md:p-10" role="tabpanel" id="ob-panel" aria-labelledby={`ob-tab-${step}`}>
          <div className="order-2 md:order-1">
            <p className="ob-rise text-6xl font-black leading-none text-transparent [-webkit-text-stroke:1.5px_rgba(251,191,36,.55)]" style={{ ...d(0), fontFamily: 'var(--font-display)' }}>
              0{step + 1}
            </p>
            <h3 className="ob-rise mt-3 text-2xl font-extrabold tracking-tight sm:text-3xl" style={{ ...d(0.08), fontFamily: 'var(--font-display)' }}>{S.title}</h3>
            <p className="ob-rise mt-3 max-w-md text-sm leading-relaxed text-slate-300" style={d(0.16)}>{S.body}</p>
            <ul className="mt-5 flex flex-wrap gap-2">
              {S.points.map((p, i) => (
                <li key={p} className="ob-rise rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-semibold text-amber-200" style={d(0.26 + i * 0.08)}>{p}</li>
              ))}
            </ul>
          </div>
          <div className="order-1 md:order-2"><Scene /></div>
        </div>

        <div className="relative grid grid-cols-4 gap-2 border-t border-slate-800/80 bg-slate-950/60 px-4 pb-4 pt-3 backdrop-blur sm:px-8" role="tablist" aria-label="Walkthrough steps">
          {STEPS.map((s, i) => {
            const active = i === step;
            return (
              <button
                key={s.tab}
                id={`ob-tab-${i}`}
                role="tab"
                type="button"
                aria-selected={active}
                aria-controls="ob-panel"
                tabIndex={active ? 0 : -1}
                onClick={() => go(i)}
                className="group text-left outline-none"
              >
                <span className="block h-1 overflow-hidden rounded-full bg-slate-700/70 group-focus-visible:ring-2 group-focus-visible:ring-amber-400">
                  {i < step && <span className="block h-full w-full rounded-full bg-amber-400" />}
                  {active && (
                    <span
                      key={`${step}-${done}`}
                      className={'ob-progress block h-full w-full origin-left rounded-full bg-amber-400 ' + (playing ? '' : 'ob-paused')}
                      style={{ '--dur': `${STEP_SECONDS}s`, ...(done ? { animation: 'none' } : {}) }}
                      onAnimationEnd={next}
                    />
                  )}
                </span>
                <span className={'mt-2 block truncate text-[11px] font-semibold transition-colors sm:text-xs ' + (active ? 'text-amber-300' : 'text-slate-500 group-hover:text-slate-300')}>
                  <span className="mr-1 tabular-nums opacity-70">0{i + 1}</span>
                  <span className={active ? '' : 'hidden sm:inline'}>{s.tab}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {showTranscript && (
        <div>
          <ol className="muted list-decimal space-y-1 pl-5 text-xs">
            {STEPS.map((s) => <li key={s.tab}>{s.transcript}</li>)}
          </ol>
          <p className="mt-2 text-xs"><a className="font-semibold text-amber-700 underline dark:text-amber-400" href="/onboarding.mp4" target="_blank" rel="noreferrer">Prefer video? Open the 16s version</a></p>
        </div>
      )}
    </div>
  );
}
