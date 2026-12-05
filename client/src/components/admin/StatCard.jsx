
export default function StatCard({ label, value, hint }) {
  return (
    <div className="card">
      <p className="muted text-xs">{label}</p>
      <p className="mt-1 text-2xl font-extrabold">{value}</p>
      {hint && <p className="muted mt-1 text-[11px]">{hint}</p>}
    </div>
  );
}