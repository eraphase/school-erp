function Header({ onOpenSidebar, onSignOut, user }) {
  const displayName = user.email.split('@')[0];

  return (
    <header className="sticky top-0 z-20 flex h-[76px] items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6 lg:px-8">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <button
          aria-label="Open navigation"
          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
          onClick={onOpenSidebar}
          type="button"
        >
          <svg aria-hidden="true" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>

        <label className="relative hidden w-full max-w-[470px] sm:block">
          <span className="sr-only">Search</span>
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <circle cx="11" cy="11" r="7" strokeWidth="1.8" />
            <path strokeLinecap="round" strokeWidth="1.8" d="m16 16 4 4" />
          </svg>
          <input
            className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-indigo-300 focus:bg-white focus:ring-4 focus:ring-indigo-50"
            placeholder="Search modules"
            type="search"
          />
        </label>
      </div>

      <div className="flex shrink-0 items-center gap-3 sm:gap-5">
        <button
          aria-label="Notifications"
          className="relative rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          type="button"
        >
          <svg aria-hidden="true" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
          </svg>
          <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-rose-500" />
        </button>

        <span aria-hidden="true" className="h-8 w-px bg-slate-200" />

        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-indigo-100 text-xs font-bold uppercase text-indigo-700">
            {displayName.slice(0, 2)}
          </span>
          <div className="hidden max-w-40 sm:block">
            <p className="truncate text-sm font-semibold text-slate-800">{displayName}</p>
            <p className="text-[11px] text-slate-500">Administrator</p>
          </div>
        </div>

        <button
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 sm:text-sm"
          onClick={onSignOut}
          type="button"
        >
          Sign out
        </button>
      </div>
    </header>
  );
}

export default Header;
