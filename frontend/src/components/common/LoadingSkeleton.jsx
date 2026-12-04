import React from 'react';

const SkeletonBlock = ({ className = '', style }) => (
  <span aria-hidden="true" className={`skeleton block ${className}`} style={style} />
);

export function InlineLoadingSkeleton({ label = 'Loading', className = '' }) {
  return (
    <span
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={`inline-flex items-center gap-3 ${className}`}
    >
      <span className="sr-only">{label}</span>
      <SkeletonBlock className="h-3 w-3 shrink-0 rounded-full" />
      <SkeletonBlock className="h-3 w-28 rounded-full" />
    </span>
  );
}

export function ListLoadingSkeleton({ label = 'Loading items', rows = 3 }) {
  const rowIndexes = Array.from({ length: rows }, (_, index) => index);

  return (
    <div role="status" aria-live="polite" aria-busy="true" className="space-y-3">
      <span className="sr-only">{label}</span>
      {rowIndexes.map((row) => (
        <div key={row} aria-hidden="true" className="glass-soft flex items-center gap-3 rounded-2xl p-3">
          <SkeletonBlock className="h-10 w-10 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <SkeletonBlock className="h-3 w-2/5 rounded-full" />
            <SkeletonBlock className="h-3 w-3/4 rounded-full" />
          </div>
          <SkeletonBlock className="h-7 w-16 shrink-0 rounded-lg" />
        </div>
      ))}
    </div>
  );
}

export function ChartLoadingSkeleton({ label = 'Loading chart', className = '' }) {
  const barHeights = [38, 62, 47, 78, 55, 88, 66, 44];

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={`flex items-end gap-3 ${className}`}
    >
      <span className="sr-only">{label}</span>
      {barHeights.map((height, index) => (
        <SkeletonBlock
          key={index}
          className="min-w-2 flex-1 rounded-t-lg"
          style={{ height: `${height}%` }}
        />
      ))}
    </div>
  );
}

export function TableLoadingSkeleton({
  label = 'Loading table',
  columns = 5,
  rows = 4,
  className = 'glass-card overflow-hidden rounded-3xl',
}) {
  const columnIndexes = Array.from({ length: columns }, (_, index) => index);
  const rowIndexes = Array.from({ length: rows }, (_, index) => index);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={className}
    >
      <span className="sr-only">{label}</span>
      <div className="overflow-x-auto">
        <table aria-hidden="true" className="w-full min-w-[640px]">
          <thead>
            <tr>
              {columnIndexes.map((column) => (
                <th key={column} className="px-4 py-4">
                  <SkeletonBlock className="h-3 w-20 rounded-full" />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rowIndexes.map((row) => (
              <tr key={row} className="border-t border-slate-200/70">
                {columnIndexes.map((column) => (
                  <td key={column} className="px-4 py-4">
                    <SkeletonBlock
                      className={`h-3 rounded-full ${column === 0 ? 'w-36' : 'w-24'}`}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function PageLoadingSkeleton({ label = 'Loading page' }) {
  return (
    <section
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="animate-fadeIn space-y-6"
    >
      <span className="sr-only">{label}</span>
      <div className="space-y-3">
        <SkeletonBlock className="h-7 w-52 rounded-xl" />
        <SkeletonBlock className="h-3 w-72 max-w-full rounded-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="glass-card space-y-4 rounded-2xl p-5">
            <SkeletonBlock className="h-4 w-24 rounded-full" />
            <SkeletonBlock className="h-8 w-20 rounded-xl" />
            <SkeletonBlock className="h-3 w-32 max-w-full rounded-full" />
          </div>
        ))}
      </div>
      <div className="glass-card space-y-5 rounded-2xl p-5">
        <div className="flex items-center justify-between gap-4">
          <SkeletonBlock className="h-5 w-36 rounded-lg" />
          <SkeletonBlock className="h-9 w-28 rounded-xl" />
        </div>
        {[0, 1, 2, 3, 4].map((item) => (
          <SkeletonBlock key={item} className="h-11 w-full rounded-xl" />
        ))}
      </div>
    </section>
  );
}

export function ScreenLoadingSkeleton({ label = 'Loading your session' }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 p-5">
      <section
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="glass-card w-full max-w-md space-y-5 rounded-3xl bg-white p-8 text-center shadow-2xl"
      >
        <span className="sr-only">{label}</span>
        <SkeletonBlock className="mx-auto h-14 w-14 rounded-2xl" />
        <SkeletonBlock className="mx-auto h-5 w-52 max-w-full rounded-lg" />
        <SkeletonBlock className="mx-auto h-3 w-64 max-w-full rounded-full" />
        <SkeletonBlock className="mx-auto h-10 w-36 rounded-xl" />
      </section>
    </main>
  );
}
