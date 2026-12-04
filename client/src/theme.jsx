import { createContext, useContext, useEffect, useState } from 'react';

const ThemeCtx = createContext(null);
export const useTheme = () => useContext(ThemeCtx);

export function ThemeProvider({ children }) {
  const [pref, setPref] = useState(() => localStorage.getItem('sfv-theme') || 'auto');
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.classList.toggle('dark', pref === 'dark' || (pref === 'auto' && mq.matches));
    apply();
    localStorage.setItem('sfv-theme', pref);
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [pref]);
  return <ThemeCtx.Provider value={{ pref, setPref }}>{children}</ThemeCtx.Provider>;
}

// Segmented "bar": Light | Dark | Auto
export function ThemeBar() {
  const { pref, setPref } = useTheme();
  const opts = [['light', '☀ Light'], ['dark', '☾ Dark'], ['auto', 'Auto']];
  return (
    <div role="group" aria-label="Colour theme" className="inline-flex overflow-hidden rounded-lg border border-slate-300 text-xs font-semibold dark:border-slate-600">
      {opts.map(([v, label]) => (
        <button key={v} type="button" onClick={() => setPref(v)} aria-pressed={pref === v}
          className={'px-2.5 py-1.5 transition-colors ' + (pref === v ? 'bg-amber-500 text-slate-900' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700')}>
          {label}
        </button>
      ))}
    </div>
  );
}
