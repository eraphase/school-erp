export function Panel({ title, description, actions, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/50">
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div>
            {title && <h2 className="text-sm font-semibold text-slate-900">{title}</h2>}
            {description && <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className="p-5 sm:p-6">{children}</div>
    </section>
  );
}

export function Button({ children, className = '', variant = 'primary', ...props }) {
  const styles = variant === 'secondary'
    ? 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
    : variant === 'danger'
      ? 'bg-rose-600 text-white hover:bg-rose-700'
      : 'bg-indigo-600 text-white hover:bg-indigo-700';
  return (
    <button
      className={`inline-flex min-h-9 items-center justify-center rounded-lg px-3.5 py-2 text-xs font-semibold transition focus:outline-none focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Field({ label, className = '', children }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-xs font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}

export function Input({ className = '', ...props }) {
  return (
    <input
      className={`h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-50 ${className}`}
      {...props}
    />
  );
}

export function Select({ className = '', children, ...props }) {
  return (
    <select
      className={`h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none transition focus:border-indigo-400 focus:ring-4 focus:ring-indigo-50 ${className}`}
      {...props}
    >
      {children}
    </select>
  );
}

export function Notice({ children, kind = 'error' }) {
  const styles = kind === 'success'
    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
    : kind === 'info'
      ? 'border-indigo-100 bg-indigo-50 text-indigo-800'
      : 'border-rose-200 bg-rose-50 text-rose-700';
  return (
    <p className={`rounded-lg border px-4 py-3 text-sm ${styles}`} role={kind === 'error' ? 'alert' : 'status'}>
      {children}
    </p>
  );
}

export function StatusBadge({ value }) {
  const label = String(value || 'unknown').replace(/_/g, ' ');
  const style = ['active', 'approved', 'sent', 'success'].includes(value)
    ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/15'
    : ['pending', 'invited'].includes(value)
      ? 'bg-amber-50 text-amber-700 ring-amber-600/15'
      : ['failed', 'inactive', 'rejected', 'revoked', 'expired', 'failure'].includes(value)
        ? 'bg-rose-50 text-rose-700 ring-rose-600/15'
        : 'bg-slate-100 text-slate-600 ring-slate-500/10';
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium capitalize ring-1 ring-inset ${style}`}>
      {label}
    </span>
  );
}

export function Loading({ label = 'Loading data…' }) {
  return <p className="py-8 text-center text-sm text-slate-500">{label}</p>;
}

export function EmptyState({ children = 'No records found.' }) {
  return <p className="py-8 text-center text-sm text-slate-500">{children}</p>;
}
