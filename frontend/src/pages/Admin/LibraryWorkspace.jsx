import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  CheckCircle2,
  Clock3,
  Download,
  Library,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  UserRound,
  Wallet,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import { TableLoadingSkeleton } from '../../components/common/LoadingSkeleton';

const TITLES = {
  dashboard: 'Library Dashboard',
  books: 'Book Catalogue',
  members: 'Library Members',
  circulation: 'Issue & Return',
  ledger: 'Circulation Ledger',
  fines: 'Fine Management',
  settings: 'Library Settings',
};
const EMPTY_BOOK = {
  isbn: '', title: '', author: '', publisher: '', category: '', shelfLocation: '',
  description: '', copies: '1', accessionPrefix: 'LIB',
};
const money = (value) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2,
}).format(Number(value) || 0);
const date = (value) => value
  ? new Date(value).toLocaleDateString('en-IN', { dateStyle: 'medium' })
  : '—';
const dateTime = (value) => value
  ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
  : '—';
const todayString = () => new Date().toISOString().slice(0, 10);
const dateAfter = (days) => {
  const value = new Date();
  value.setDate(value.getDate() + days);
  return value.toISOString().slice(0, 10);
};

const Field = ({ label, value, onChange, type = 'text', required = false, ...props }) => (
  <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
    <span>{label}{required ? ' *' : ''}</span>
    <input
      type={type}
      required={required}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-medium text-slate-900 outline-none focus:border-indigo-400"
      {...props}
    />
  </label>
);
const SelectField = ({ label, value, onChange, children, required = false }) => (
  <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
    <span>{label}{required ? ' *' : ''}</span>
    <select
      required={required}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-medium text-slate-900 outline-none focus:border-indigo-400"
    >
      {children}
    </select>
  </label>
);
const PanelTitle = ({ title, detail, icon, action }) => {
  const IconComponent = icon;
  return (
    <header className="glass-card mb-6 flex flex-col gap-4 rounded-3xl p-6 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold"><IconComponent className="h-5 w-5 text-indigo-600" />{title}</h1>
        <p className="mt-1 text-xs text-slate-500">{detail}</p>
      </div>
      {action}
    </header>
  );
};
const Notice = ({ error, success }) => (
  <>
    {error && <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
    {success && <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">{success}</p>}
  </>
);
const DataTable = ({ headers, children, empty, loading }) => {
  if (loading) return <TableLoadingSkeleton label="Loading library data" columns={headers.length} />;
  if (!children || children.length === 0) {
    return <div className="glass-card rounded-3xl p-8 text-center text-sm text-slate-500">{empty}</div>;
  }

  return (
    <div className="glass-card overflow-hidden rounded-3xl">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="bg-white/60 text-[11px] uppercase tracking-wide text-slate-500">
            <tr>{headers.map((header) => <th key={header} className="px-4 py-3 font-bold">{header}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-200/70">{children}</tbody>
        </table>
      </div>
    </div>
  );
};
const Cell = ({ children, className = '' }) => <td className={`px-4 py-3 align-middle ${className}`}>{children}</td>;
const Button = ({ children, className = '', ...props }) => (
  <button
    className={`inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    {...props}
  >{children}</button>
);
const SearchBox = ({ value, onChange, placeholder = 'Search…' }) => (
  <label className="relative block w-full sm:max-w-xs">
    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
    <input
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-indigo-400"
    />
  </label>
);

const LibraryWorkspace = ({ view = 'dashboard' }) => {
  const [summary, setSummary] = useState(null);
  const [books, setBooks] = useState([]);
  const [members, setMembers] = useState([]);
  const [loans, setLoans] = useState([]);
  const [fines, setFines] = useState([]);
  const [settings, setSettings] = useState({ loan_period_days: 14, max_active_loans: 3, fine_per_day: 2 });
  const [bookForm, setBookForm] = useState(EMPTY_BOOK);
  const [issueForm, setIssueForm] = useState({ memberUsername: '', bookId: '', dueAt: dateAfter(14), notes: '' });
  const [editingBook, setEditingBook] = useState(null);
  const [search, setSearch] = useState('');
  const [loanStatus, setLoanStatus] = useState('open');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const reload = () => setReloadToken((value) => value + 1);
  const apiError = (caught) => {
    setError(caught instanceof Error ? caught.message : 'The request failed.');
    setSuccess('');
  };
  const notify = (message) => {
    setSuccess(message);
    setError('');
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const requests = [];
      if (view === 'dashboard') requests.push(apiFetch('/library/summary').then((data) => setSummary(data)));
      if (view === 'books') requests.push(apiFetch(`/library/books?search=${encodeURIComponent(search)}`).then((data) => setBooks(data.books)));
      if (view === 'members') requests.push(apiFetch(`/library/members?search=${encodeURIComponent(search)}`).then((data) => setMembers(data.members)));
      if (view === 'circulation' || view === 'ledger') {
        requests.push(
          apiFetch(view === 'circulation'
            ? `/library/loans/open?search=${encodeURIComponent(search)}`
            : `/library/loans?status=${encodeURIComponent(loanStatus)}&search=${encodeURIComponent(search)}`)
            .then((data) => setLoans(data.loans)),
          apiFetch('/library/books').then((data) => setBooks(data.books.filter((book) => book.is_active))),
          apiFetch('/library/members').then((data) => setMembers(data.members)),
          apiFetch('/library/settings').then((data) => setSettings(data.settings)),
        );
      }
      if (view === 'fines') requests.push(apiFetch('/library/fines').then((data) => setFines(data.fines)));
      if (view === 'settings') requests.push(apiFetch('/library/settings').then((data) => setSettings(data.settings)));
      await Promise.all(requests);
    } catch (caught) {
      apiError(caught);
    } finally {
      setLoading(false);
    }
  }, [view, search, loanStatus]);

  useEffect(() => {
    loadData();
  }, [loadData, reloadToken]);

  useEffect(() => {
    if (view === 'circulation') {
      setIssueForm((current) => ({
        ...current,
        dueAt: dateAfter(Number(settings.loan_period_days) || 14),
      }));
    }
  }, [settings.loan_period_days, view]);

  const activeLoans = useMemo(() => loans.filter((loan) => !loan.returned_at), [loans]);
  const submit = async (operation) => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const message = await operation();
      notify(message || 'Changes saved.');
      reload();
    } catch (caught) {
      apiError(caught);
    } finally {
      setSaving(false);
    }
  };

  const saveBook = (event) => {
    event.preventDefault();
    const isEditing = Boolean(editingBook);
    const payload = { ...bookForm };
    if (isEditing) {
      payload.isActive = editingBook.is_active;
      delete payload.copies;
      delete payload.accessionPrefix;
    }
    submit(async () => {
      const result = await apiFetch(isEditing ? `/library/books/${editingBook.id}` : '/library/books', {
        method: isEditing ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      setBookForm(EMPTY_BOOK);
      setEditingBook(null);
      return result.message || 'Book saved.';
    });
  };

  const editBook = (book) => {
    setEditingBook(book);
    setBookForm({
      isbn: book.isbn || '', title: book.title, author: book.author || '',
      publisher: book.publisher || '', category: book.category || '',
      shelfLocation: book.shelf_location || '', description: book.description || '',
      copies: '1', accessionPrefix: 'LIB',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleBook = (book) => submit(async () => {
    const result = await apiFetch(`/library/books/${book.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        isbn: book.isbn, title: book.title, author: book.author, publisher: book.publisher,
        category: book.category, shelfLocation: book.shelf_location, description: book.description,
        isActive: !book.is_active,
      }),
    });
    return result.message;
  });

  const issueBook = (event) => {
    event.preventDefault();
    submit(async () => {
      const result = await apiFetch('/library/loans/issue', {
        method: 'POST',
        body: JSON.stringify(issueForm),
      });
      setIssueForm((current) => ({ ...current, memberUsername: '', bookId: '', notes: '' }));
      return `${result.message} Accession: ${result.accessionNumber}.`;
    });
  };

  const actOnLoan = (loan, action) => submit(async () => {
    const result = await apiFetch(`/library/loans/${loan.id}/${action}`, { method: 'POST', body: '{}' });
    return result.message;
  });

  const payFine = (fine) => submit(async () => {
    const result = await apiFetch(`/library/fines/${fine.id}/pay`, { method: 'POST', body: '{}' });
    return result.message;
  });

  const saveSettings = (event) => {
    event.preventDefault();
    submit(async () => {
      const result = await apiFetch('/library/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          loanPeriodDays: Number(settings.loan_period_days),
          maxActiveLoans: Number(settings.max_active_loans),
          finePerDay: Number(settings.fine_per_day),
        }),
      });
      return result.message;
    });
  };

  const downloadLoans = () => {
    const columns = ['Member', 'Username', 'Role', 'Book', 'Accession', 'Issued', 'Due', 'Returned', 'Fine'];
    const escape = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
    const csv = [columns, ...loans.map((loan) => [
      loan.member_name, loan.member_username, loan.member_role, loan.title, loan.accession_number,
      loan.issued_at, loan.due_at, loan.returned_at || '', loan.fine_amount,
    ])].map((row) => row.map(escape).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'library-circulation.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const title = TITLES[view] || TITLES.dashboard;
  const detailByView = {
    dashboard: 'Overview of the catalogue, book circulation and overdue returns.',
    books: 'Maintain the catalogue and track individual accessioned copies.',
    members: 'School students and staff are automatically available as library members.',
    circulation: 'Issue available copies, record returns and renew a loan once.',
    ledger: 'Search and review active and completed circulation records.',
    fines: 'Review overdue fines and record when a fine has been collected.',
    settings: 'Set loan periods, member borrowing limits and overdue fine rates.',
  };
  const stats = summary ? [
    ['Active titles', summary.title_count, BookOpen, 'Titles currently listed'],
    ['Available copies', summary.available_copies, CheckCircle2, 'Ready to issue'],
    ['On loan', summary.issued_copies, Clock3, `${summary.active_loans} active loans`],
    ['Overdue', summary.overdue_count, AlertTriangle, 'Require follow-up'],
    ['Outstanding fines', money(summary.outstanding_fines), Wallet, 'Unpaid returned-book fines'],
  ] : [];

  return (
    <div className="space-y-6 p-4 md:p-6">
      <PanelTitle
        title={title}
        detail={detailByView[view] || 'Library operations and circulation.'}
        icon={Library}
        action={view === 'books' ? (
          <Button onClick={() => {
            setEditingBook(null);
            setBookForm(EMPTY_BOOK);
          }}><Plus className="h-4 w-4" />Add book</Button>
        ) : view === 'ledger' ? (
          <Button onClick={downloadLoans} className="bg-slate-800 hover:bg-slate-900">
            <Download className="h-4 w-4" />Export CSV
          </Button>
        ) : null}
      />
      <Notice error={error} success={success} />

      {view === 'dashboard' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {stats.map(([label, value, icon, detail]) => {
              const IconComponent = icon;
              return (
                <article key={label} className="glass-card rounded-2xl p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</span>
                    <IconComponent className="h-5 w-5 text-indigo-600" />
                  </div>
                  <p className="mt-3 text-2xl font-extrabold text-slate-900">{value ?? (loading ? '…' : '0')}</p>
                  <p className="mt-1 text-xs text-slate-500">{detail}</p>
                </article>
              );
            })}
          </div>
          <DataTable headers={['Book', 'Member', 'Accession', 'Issued', 'Due']} loading={loading} empty="No circulation activity yet.">
            {(summary?.recent_loans || []).map((loan) => (
              <tr key={loan.id}>
                <Cell className="font-semibold">{loan.title}</Cell>
                <Cell>{loan.member_name} <span className="text-xs text-slate-400">({loan.member_username})</span></Cell>
                <Cell>{loan.accession_number}</Cell>
                <Cell>{dateTime(loan.issued_at)}</Cell>
                <Cell>{date(loan.due_at)}</Cell>
              </tr>
            ))}
          </DataTable>
        </>
      )}

      {view === 'books' && (
        <>
          <form onSubmit={saveBook} className="glass-card grid gap-4 rounded-3xl p-5 sm:grid-cols-2 xl:grid-cols-4">
            <div className="sm:col-span-2 xl:col-span-4">
              <h2 className="font-bold">{editingBook ? 'Edit catalogue entry' : 'Add a book and register copies'}</h2>
              <p className="mt-1 text-xs text-slate-500">Each copy receives a unique accession number for issue and return tracking.</p>
            </div>
            <Field label="Title" required value={bookForm.title} onChange={(value) => setBookForm({ ...bookForm, title: value })} />
            <Field label="Author" value={bookForm.author} onChange={(value) => setBookForm({ ...bookForm, author: value })} />
            <Field label="ISBN" value={bookForm.isbn} onChange={(value) => setBookForm({ ...bookForm, isbn: value })} />
            <Field label="Category" value={bookForm.category} onChange={(value) => setBookForm({ ...bookForm, category: value })} />
            <Field label="Publisher" value={bookForm.publisher} onChange={(value) => setBookForm({ ...bookForm, publisher: value })} />
            <Field label="Shelf location" value={bookForm.shelfLocation} onChange={(value) => setBookForm({ ...bookForm, shelfLocation: value })} />
            {!editingBook && <>
              <Field label="Number of copies" type="number" min="1" max="1000" required value={bookForm.copies} onChange={(value) => setBookForm({ ...bookForm, copies: value })} />
              <Field label="Accession prefix" required value={bookForm.accessionPrefix} onChange={(value) => setBookForm({ ...bookForm, accessionPrefix: value })} />
            </>}
            <div className="sm:col-span-2 xl:col-span-4">
              <Field label="Description / notes" value={bookForm.description} onChange={(value) => setBookForm({ ...bookForm, description: value })} />
            </div>
            <div className="flex gap-2 sm:col-span-2 xl:col-span-4">
              <Button type="submit" disabled={saving}><Plus className="h-4 w-4" />{saving ? 'Saving…' : editingBook ? 'Save changes' : 'Add book'}</Button>
              {editingBook && <Button type="button" className="bg-slate-500 hover:bg-slate-600" onClick={() => { setEditingBook(null); setBookForm(EMPTY_BOOK); }}>Cancel</Button>}
            </div>
          </form>
          <div className="flex justify-end"><SearchBox value={search} onChange={setSearch} placeholder="Title, author, ISBN, accession…" /></div>
          <DataTable headers={['Book', 'ISBN / Author', 'Category / Shelf', 'Copies', 'Status', 'Actions']} loading={loading} empty="No books match this search.">
            {books.map((book) => (
              <tr key={book.id}>
                <Cell><p className="font-bold">{book.title}</p><p className="mt-1 text-xs text-slate-500">{book.publisher || 'Publisher not set'}</p></Cell>
                <Cell>{book.isbn || '—'}<p className="mt-1 text-xs text-slate-500">{book.author || 'Author not set'}</p></Cell>
                <Cell>{book.category || '—'}<p className="mt-1 text-xs text-slate-500">{book.shelf_location || 'No shelf assigned'}</p></Cell>
                <Cell>{book.available_copies} available / {book.total_copies} total</Cell>
                <Cell><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${book.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{book.is_active ? 'Active' : 'Archived'}</span></Cell>
                <Cell><div className="flex gap-2">
                  <button title="Edit book" onClick={() => editBook(book)} className="rounded-lg border p-2 text-slate-600 hover:bg-slate-50"><Pencil className="h-4 w-4" /></button>
                  <button title={book.is_active ? 'Archive book' : 'Restore book'} onClick={() => toggleBook(book)} className="rounded-lg border p-2 text-slate-600 hover:bg-slate-50">
                    {book.is_active ? <Archive className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />}
                  </button>
                </div></Cell>
              </tr>
            ))}
          </DataTable>
        </>
      )}

      {view === 'members' && (
        <>
          <div className="flex flex-col gap-3 rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4 text-sm text-indigo-900 sm:flex-row sm:items-center">
            <UserRound className="h-5 w-5 shrink-0" />
            <p>Library memberships use existing active student, teacher and employee accounts. Create or update a person in their normal school management module.</p>
          </div>
          <div className="flex justify-end"><SearchBox value={search} onChange={setSearch} placeholder="Search name or username…" /></div>
          <DataTable headers={['Member', 'Username', 'Account type', 'Status']} loading={loading} empty="No active school members found.">
            {members.map((member) => (
              <tr key={member.username}>
                <Cell className="font-semibold">{member.name || member.username}</Cell>
                <Cell>{member.username}</Cell>
                <Cell className="capitalize">{member.role}</Cell>
                <Cell><span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-700">Active</span></Cell>
              </tr>
            ))}
          </DataTable>
        </>
      )}

      {view === 'circulation' && (
        <>
          <form onSubmit={issueBook} className="glass-card grid gap-4 rounded-3xl p-5 sm:grid-cols-2 xl:grid-cols-4">
            <div className="sm:col-span-2 xl:col-span-4">
              <h2 className="font-bold">Issue a book</h2>
              <p className="mt-1 text-xs text-slate-500">Default due date uses the current library loan period ({settings.loan_period_days} days).</p>
            </div>
            <SelectField label="Member" required value={issueForm.memberUsername} onChange={(value) => setIssueForm({ ...issueForm, memberUsername: value })}>
              <option value="">Select an active student or staff member</option>
              {members.map((member) => <option key={member.username} value={member.username}>{member.name || member.username} — {member.username} ({member.role})</option>)}
            </SelectField>
            <SelectField label="Book" required value={issueForm.bookId} onChange={(value) => setIssueForm({ ...issueForm, bookId: value })}>
              <option value="">Select an available title</option>
              {books.filter((book) => Number(book.available_copies) > 0).map((book) => (
                <option key={book.id} value={book.id}>{book.title} ({book.available_copies} available)</option>
              ))}
            </SelectField>
            <Field label="Due date" required type="date" min={todayString()} value={issueForm.dueAt} onChange={(value) => setIssueForm({ ...issueForm, dueAt: value })} />
            <Field label="Notes" value={issueForm.notes} onChange={(value) => setIssueForm({ ...issueForm, notes: value })} />
            <div className="sm:col-span-2 xl:col-span-4"><Button type="submit" disabled={saving}><Plus className="h-4 w-4" />Issue book</Button></div>
          </form>
          <DataTable headers={['Book / Copy', 'Member', 'Issued', 'Due', 'Status', 'Actions']} loading={loading} empty="No active loans.">
            {activeLoans.map((loan) => (
              <tr key={loan.id}>
                <Cell><p className="font-semibold">{loan.title}</p><p className="mt-1 text-xs text-slate-500">{loan.accession_number}</p></Cell>
                <Cell>{loan.member_name}<p className="mt-1 text-xs text-slate-500">{loan.member_username} · {loan.member_role}</p></Cell>
                <Cell>{dateTime(loan.issued_at)}</Cell>
                <Cell>{date(loan.due_at)}</Cell>
                <Cell><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${loan.is_overdue ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>{loan.is_overdue ? 'Overdue' : 'On loan'}</span></Cell>
                <Cell><div className="flex gap-2">
                  <Button className="px-3 py-2" onClick={() => actOnLoan(loan, 'return')} disabled={saving}>Return</Button>
                  {Number(loan.renewal_count) === 0 && <Button className="bg-slate-700 px-3 py-2 hover:bg-slate-800" onClick={() => actOnLoan(loan, 'renew')} disabled={saving}>Renew</Button>}
                </div></Cell>
              </tr>
            ))}
          </DataTable>
        </>
      )}

      {view === 'ledger' && (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <SelectField label="Record status" value={loanStatus} onChange={setLoanStatus}>
              <option value="">All loans</option><option value="open">Active loans</option>
              <option value="overdue">Overdue</option><option value="returned">Returned</option>
            </SelectField>
            <SearchBox value={search} onChange={setSearch} placeholder="Book, accession, member…" />
          </div>
          <DataTable headers={['Book / Copy', 'Member', 'Issued', 'Due', 'Returned', 'Fine', 'Status']} loading={loading} empty="No circulation records found.">
            {loans.map((loan) => (
              <tr key={loan.id}>
                <Cell><p className="font-semibold">{loan.title}</p><p className="mt-1 text-xs text-slate-500">{loan.accession_number}</p></Cell>
                <Cell>{loan.member_name}<p className="mt-1 text-xs text-slate-500">{loan.member_username} · {loan.member_role}</p></Cell>
                <Cell>{dateTime(loan.issued_at)}</Cell><Cell>{date(loan.due_at)}</Cell>
                <Cell>{dateTime(loan.returned_at)}</Cell><Cell>{money(loan.fine_amount)}</Cell>
                <Cell><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${loan.returned_at ? 'bg-slate-100 text-slate-600' : loan.is_overdue ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                  {loan.returned_at ? 'Returned' : loan.is_overdue ? 'Overdue' : 'On loan'}
                </span></Cell>
              </tr>
            ))}
          </DataTable>
        </>
      )}

      {view === 'fines' && (
        <DataTable headers={['Member', 'Book / Copy', 'Returned', 'Fine amount', 'Payment status', 'Action']} loading={loading} empty="No overdue fines have been recorded.">
          {fines.map((fine) => (
            <tr key={fine.id}>
              <Cell className="font-semibold">{fine.member_name}<p className="mt-1 text-xs text-slate-500">{fine.member_username}</p></Cell>
              <Cell>{fine.title}<p className="mt-1 text-xs text-slate-500">{fine.accession_number}</p></Cell>
              <Cell>{dateTime(fine.returned_at)}</Cell><Cell className="font-bold">{money(fine.fine_amount)}</Cell>
              <Cell><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${fine.fine_paid_at ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
                {fine.fine_paid_at ? `Paid ${date(fine.fine_paid_at)}` : 'Outstanding'}
              </span></Cell>
              <Cell>{!fine.fine_paid_at && <Button onClick={() => payFine(fine)} disabled={saving}>Mark paid</Button>}</Cell>
            </tr>
          ))}
        </DataTable>
      )}

      {view === 'settings' && (
        <form onSubmit={saveSettings} className="glass-card max-w-2xl space-y-5 rounded-3xl p-6">
          <div>
            <h2 className="font-bold">Circulation rules</h2>
            <p className="mt-1 text-xs text-slate-500">These settings apply to new issues and future returns.</p>
          </div>
          <Field label="Loan period (days)" required type="number" min="1" max="365" value={settings.loan_period_days} onChange={(value) => setSettings({ ...settings, loan_period_days: value })} />
          <Field label="Maximum active loans per member" required type="number" min="1" max="100" value={settings.max_active_loans} onChange={(value) => setSettings({ ...settings, max_active_loans: value })} />
          <Field label="Fine per overdue day (INR)" required type="number" min="0" step="0.01" value={settings.fine_per_day} onChange={(value) => setSettings({ ...settings, fine_per_day: value })} />
          <Button type="submit" disabled={saving}><Settings className="h-4 w-4" />{saving ? 'Saving…' : 'Save library rules'}</Button>
        </form>
      )}
    </div>
  );
};

export default LibraryWorkspace;
