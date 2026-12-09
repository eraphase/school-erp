import { useMemo, useState } from 'react';

const moduleOptions = [
  { label: 'Dashboard', module: 'Dashboard', page: 'dashboard' },
  { label: 'Team & Access Management', module: 'Team & Access Management', page: 'team_dashboard' },
  { label: 'Subscription creation', module: 'Subscription Desk', page: 'subscriptions' },
  { label: 'School handle', module: 'Subscription Desk', page: 'school_handle' },
  { label: 'Subscription management', module: 'Subscription Desk', page: 'management' },
  { label: 'All schools', module: 'School Desk', page: 'all_schools' },
  { label: 'School assigning', module: 'School Desk', page: 'school_assigning' },
];

function Header({ onSignOut, onNavigate, user }) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const displayName = user?.name || user?.email?.split('@')[0] || 'Administrator';
  const initials = displayName.slice(0, 2).toUpperCase();
  const todayLabel = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date());
  const results = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return query ? moduleOptions.filter((option) => option.label.toLowerCase().includes(query)) : [];
  }, [searchQuery]);

  function chooseModule(option) {
    onNavigate(option.module, option.page);
    setSearchQuery('');
    setSearchOpen(false);
  }

  function submitSearch(event) {
    event.preventDefault();
    if (results[0]) chooseModule(results[0]);
  }

  return (
    <header className="relative z-40 flex h-[76px] shrink-0 items-center justify-between border-b border-slate-200 bg-[#fdfdfd] py-3 pl-16 pr-4 font-sans select-none sm:pl-6 sm:pr-6 min-[501px]:pl-6">
      <div className="flex min-w-0 flex-col">
        <h1 className="flex items-center gap-1.5 truncate text-lg font-extrabold tracking-tight text-slate-950 sm:text-[27px]">
          Hi, {displayName}!
        </h1>
        <p className="mt-0.5 truncate text-xs text-slate-500">{todayLabel}</p>
      </div>

      <div className="relative flex shrink-0 items-center gap-2 sm:gap-3">
        <form
          className={`relative h-11 overflow-visible transition-[width] duration-200 ${searchOpen ? 'w-[min(320px,calc(100vw-220px))]' : 'w-11'}`}
          onMouseEnter={() => setSearchOpen(true)}
          onMouseLeave={() => {
            if (!searchQuery.trim() && document.activeElement?.tagName !== 'INPUT') setSearchOpen(false);
          }}
          onSubmit={submitSearch}
        >
          <div className={`relative flex h-full items-center overflow-hidden shadow-[0_4px_14px_rgba(15,23,42,0.08)] transition-all duration-200 ${
            searchOpen
              ? 'rounded-full border border-slate-200 bg-white focus-within:shadow-[0_6px_18px_rgba(15,23,42,0.12)]'
              : 'rounded-2xl border border-transparent bg-[#15161a]'
          }`}>
            <svg aria-hidden="true" className={`pointer-events-none absolute z-10 h-5 w-5 transition-all ${searchOpen ? 'left-4' : 'left-1/2 -translate-x-1/2'}`} fill="none" viewBox="0 0 24 24">
              <circle cx="10.5" cy="10.5" r="6.5" stroke={searchOpen ? '#15161a' : '#ffffff'} strokeWidth="2" />
              <path d="m15.5 15.5 4 4" stroke="#fbbf24" strokeLinecap="round" strokeWidth="2.5" />
            </svg>
            <input
              aria-label="Search modules"
              className={`h-full min-w-0 flex-1 bg-transparent pl-12 pr-4 text-sm font-medium text-slate-800 outline-none placeholder:text-slate-400 transition-opacity ${
                searchOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
              onChange={(event) => setSearchQuery(event.target.value)}
              onFocus={() => setSearchOpen(true)}
              placeholder="Search modules..."
              tabIndex={searchOpen ? 0 : -1}
              value={searchQuery}
            />
            {searchOpen && searchQuery && (
              <button
                aria-label="Clear search"
                className="absolute right-2 rounded-full p-1.5 text-slate-500 hover:bg-slate-100"
                onClick={() => setSearchQuery('')}
                type="button"
              >
                <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m6 6 12 12M18 6 6 18" /></svg>
              </button>
            )}
          </div>
          {searchOpen && searchQuery && (
            <div className="absolute right-0 top-full z-50 mt-2 w-full min-w-56 overflow-hidden rounded-2xl border border-slate-200 bg-white text-xs shadow-xl">
              {results.length ? results.map((option) => (
                <button
                  key={option.module}
                  className="w-full px-4 py-3 text-left font-semibold text-slate-700 transition hover:bg-slate-50"
                  onClick={() => chooseModule(option)}
                  type="button"
                >
                  {option.label}
                </button>
              )) : <p className="px-4 py-3 text-slate-500">No modules found.</p>}
            </div>
          )}
        </form>

        <span aria-hidden="true" className="mx-1 h-4 w-px bg-slate-300/60" />

        <div className="relative">
          <button
            aria-expanded={showNotifications}
            aria-label="Notifications"
            className={`relative flex h-11 w-11 items-center justify-center rounded-xl border transition-all ${
              showNotifications
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-950'
            }`}
            onClick={() => {
              setShowNotifications((shown) => !shown);
              setShowProfile(false);
            }}
            type="button"
          >
            <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7">
              <path strokeLinecap="round" strokeLinejoin="round" d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
            </svg>
          </button>
          {showNotifications && (
            <div className="absolute right-0 z-50 mt-3 w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white text-xs shadow-xl">
              <p className="border-b border-slate-100 px-4 py-3 font-semibold text-slate-800">Notifications</p>
              <p className="px-4 py-5 text-center text-slate-500">No recent notifications.</p>
            </div>
          )}
        </div>

        <span aria-hidden="true" className="mx-1 h-4 w-px bg-slate-300/60" />

        <div className="relative">
          <button
            aria-expanded={showProfile}
            aria-label="Open profile menu"
            className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border border-slate-200 bg-white text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50"
            onClick={() => {
              setShowProfile((shown) => !shown);
              setShowNotifications(false);
            }}
            type="button"
          >
            {initials}
          </button>
          {showProfile && (
            <div className="absolute right-0 z-50 mt-3 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white py-1.5 text-xs font-semibold text-slate-800 shadow-xl">
              <div className="border-b border-slate-100 px-3 py-2">
                <p className="truncate">{displayName}</p>
                <p className="mt-0.5 truncate text-[10px] font-medium text-slate-500">{user?.email || 'Administrator'}</p>
              </div>
              <button
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-rose-600 transition hover:bg-rose-50"
                onClick={onSignOut}
                type="button"
              >
                <svg aria-hidden="true" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M10 17l5-5-5-5m5 5H3m9-9h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" /></svg>
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export default Header;
