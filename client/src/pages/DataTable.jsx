import { useMemo, useState } from 'react';

export default function DataTable({
  columns,
  rows,
  empty = 'Nothing to show.',
  searchPlaceholder = 'Search…',
  pageSize = 25,
  getSearchText
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    if (!query.trim()) return rows;
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      const text = getSearchText ? getSearchText(row) : Object.values(row).join(' ');
      return String(text).toLowerCase().includes(q);
    });
  }, [rows, query, getSearchText]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pageCount - 1);
  const slice = filtered.slice(current * pageSize, (current + 1) * pageSize);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <input
          className="input max-w-xs"
          placeholder={searchPlaceholder}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setPage(0); }}
        />
        <span className="muted text-xs">
          {filtered.length} row{filtered.length === 1 ? '' : 's'}
          {filtered.length !== rows.length && ` of ${rows.length}`}
        </span>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/50">
            <tr>
              {columns.map((c) => (
                <th key={c.key} className="th">{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {slice.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="td muted text-center">{empty}</td>
              </tr>
            ) : (
              slice.map((row, i) => (
                <tr key={row.id ?? row.key ?? i}>
                  {columns.map((c) => (
                    <td key={c.key} className="td">{c.render ? c.render(row) : row[c.key]}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {pageCount > 1 && (
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            className="btn-ghost !py-1.5 text-xs"
            disabled={current === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            ← Previous
          </button>
          <span className="muted text-xs">
            Page {current + 1} of {pageCount}
          </span>
          <button
            type="button"
            className="btn-ghost !py-1.5 text-xs"
            disabled={current >= pageCount - 1}
            onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
          >
            Next →
          </button>
        </div>
      )}
    </div>
  );
}
