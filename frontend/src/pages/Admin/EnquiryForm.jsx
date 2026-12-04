import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  ClipboardPlus,
  Loader2,
  Pencil,
  Phone,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import { getStoredSession } from '../../components/common/auth';
import { saveModuleState, useModuleState } from '../../components/common/moduleState';
import { useMasterData } from '../../components/common/masterData';
import { TableLoadingSkeleton } from '../../components/common/LoadingSkeleton';

const ENQUIRIES_NAMESPACE = 'admin-reception-enquiries';
const EMPTY_FORM = {
  studentName: '',
  dateOfBirth: '',
  gender: '',
  admissionClass: '',
  guardianName: '',
  guardianPhone: '',
  guardianEmail: '',
  address: '',
  source: 'Walk-in',
  followUpDate: '',
  notes: '',
};
const ENQUIRY_STATUSES = {
  new: 'New',
  follow_up: 'Follow-up',
  admitted: 'Admitted',
  not_interested: 'Not interested',
};
const STATUS_STYLES = {
  new: 'bg-blue-50 text-blue-700',
  follow_up: 'bg-amber-50 text-amber-800',
  admitted: 'bg-emerald-50 text-emerald-700',
  not_interested: 'bg-slate-100 text-slate-600',
};

const makeEnquiryId = () =>
  globalThis.crypto?.randomUUID?.() || `enquiry-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const formatDate = (value) => {
  if (!value) return 'Not set';
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? 'Not set'
    : date.toLocaleDateString('en-IN', { dateStyle: 'medium' });
};

const EnquiryForm = () => {
  const { classes } = useMasterData();
  const [enquiries, , enquiryState] = useModuleState(ENQUIRIES_NAMESPACE, []);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');

  const enquiryList = useMemo(() => (Array.isArray(enquiries) ? enquiries : []), [enquiries]);
  const query = search.trim().toLowerCase();
  const visibleEnquiries = useMemo(
    () => enquiryList
      .filter((enquiry) => statusFilter === 'all' || enquiry.status === statusFilter)
      .filter((enquiry) => !query || [
        enquiry.studentName,
        enquiry.guardianName,
        enquiry.guardianPhone,
        enquiry.guardianEmail,
        enquiry.admissionClass,
        enquiry.source,
      ].some((value) => String(value || '').toLowerCase().includes(query)))
      .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()),
    [enquiryList, query, statusFilter]
  );
  const countByStatus = (status) => enquiryList.filter((item) => item.status === status).length;

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingId('');
  };

  const updateForm = (field, value) => setForm((current) => ({ ...current, [field]: value }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (enquiryState.isLoading) {
      setError('Enquiries are still loading. Please wait and try again.');
      return;
    }
    if (!form.studentName.trim() || !form.admissionClass.trim() || !form.guardianName.trim() || !form.guardianPhone.trim()) {
      setError('Enter the student name, class of interest, guardian name, and contact number.');
      return;
    }
    if (form.dateOfBirth && new Date(`${form.dateOfBirth}T00:00:00`) > new Date()) {
      setError('Date of birth cannot be in the future.');
      return;
    }

    const now = new Date().toISOString();
    const session = getStoredSession() || {};
    const existing = enquiryList.find((item) => item.id === editingId);
    const nextEnquiry = {
      ...(existing || {}),
      ...form,
      studentName: form.studentName.trim(),
      admissionClass: form.admissionClass.trim(),
      guardianName: form.guardianName.trim(),
      guardianPhone: form.guardianPhone.trim(),
      guardianEmail: form.guardianEmail.trim(),
      address: form.address.trim(),
      notes: form.notes.trim(),
      id: existing?.id || makeEnquiryId(),
      status: existing?.status || 'new',
      createdAt: existing?.createdAt || now,
      createdBy: existing?.createdBy || session.username || session.displayName || 'School staff',
      updatedAt: now,
      updatedBy: session.username || session.displayName || 'School staff',
    };
    const nextList = existing
      ? enquiryList.map((item) => item.id === existing.id ? nextEnquiry : item)
      : [nextEnquiry, ...enquiryList];

    setSaving('form');
    try {
      await saveModuleState(ENQUIRIES_NAMESPACE, nextList);
      resetForm();
    } catch (saveError) {
      setError(saveError.message || 'Admission enquiry could not be saved.');
    } finally {
      setSaving('');
    }
  };

  const beginEdit = (enquiry) => {
    setForm({ ...EMPTY_FORM, ...enquiry });
    setEditingId(enquiry.id);
    setError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const updateStatus = async (enquiry, status) => {
    setError('');
    setSaving(enquiry.id);
    const session = getStoredSession() || {};
    const now = new Date().toISOString();
    const nextList = enquiryList.map((item) => item.id === enquiry.id
      ? { ...item, status, updatedAt: now, updatedBy: session.username || session.displayName || 'School staff' }
      : item);
    try {
      await saveModuleState(ENQUIRIES_NAMESPACE, nextList);
    } catch (saveError) {
      setError(saveError.message || 'Enquiry status could not be updated.');
    } finally {
      setSaving('');
    }
  };

  return (
    <main className="min-h-screen flex-1 bg-slate-50 p-4 text-slate-900 sm:p-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-violet-50 p-3 text-violet-600"><ClipboardPlus size={23} /></div>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-violet-600">Reception Desk</p>
              <h1 className="text-2xl font-black">Admission Enquiry Form</h1>
              <p className="mt-1 text-sm text-slate-500">Record prospective students and follow up on admission enquiries.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="rounded-2xl bg-blue-50 px-4 py-3"><p className="text-xs font-semibold text-blue-700">New</p><p className="text-xl font-black text-blue-950">{countByStatus('new')}</p></div>
            <div className="rounded-2xl bg-amber-50 px-4 py-3"><p className="text-xs font-semibold text-amber-800">Follow-up</p><p className="text-xl font-black text-amber-950">{countByStatus('follow_up')}</p></div>
            <div className="rounded-2xl bg-emerald-50 px-4 py-3"><p className="text-xs font-semibold text-emerald-700">Admitted</p><p className="text-xl font-black text-emerald-950">{countByStatus('admitted')}</p></div>
          </div>
        </header>

        {(error || enquiryState.error) && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">{error || enquiryState.error}</p>}

        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <UserPlus className="text-violet-600" size={19} />
              <h2 className="text-lg font-black">{editingId ? 'Edit admission enquiry' : 'New admission enquiry'}</h2>
            </div>
            {editingId && <button type="button" onClick={resetForm} className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100"><X size={15} /> Cancel edit</button>}
          </div>
          <form onSubmit={handleSubmit} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <label className="space-y-1.5">
              <span className="text-sm font-bold text-slate-700">Student name</span>
              <input required maxLength={120} value={form.studentName} onChange={(event) => updateForm('studentName', event.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-3" autoComplete="off" />
            </label>
            <label className="space-y-1.5">
              <span className="text-sm font-bold text-slate-700">Class applying for</span>
              <input required list="reception-class-options" maxLength={80} value={form.admissionClass} onChange={(event) => updateForm('admissionClass', event.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-3" placeholder="Select or enter class" />
              <datalist id="reception-class-options">{classes.map((classRecord) => <option key={classRecord.id} value={classRecord.name} />)}</datalist>
            </label>
            <label className="space-y-1.5">
              <span className="text-sm font-bold text-slate-700">Date of birth</span>
              <input type="date" value={form.dateOfBirth} onChange={(event) => updateForm('dateOfBirth', event.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-3" />
            </label>
            <label className="space-y-1.5">
              <span className="text-sm font-bold text-slate-700">Gender</span>
              <select value={form.gender} onChange={(event) => updateForm('gender', event.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3">
                <option value="">Select</option><option>Female</option><option>Male</option><option>Other</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-sm font-bold text-slate-700">Parent / guardian name</span>
              <input required maxLength={120} value={form.guardianName} onChange={(event) => updateForm('guardianName', event.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-3" autoComplete="name" />
            </label>
            <label className="space-y-1.5">
              <span className="text-sm font-bold text-slate-700">Contact number</span>
              <input required type="tel" maxLength={30} value={form.guardianPhone} onChange={(event) => updateForm('guardianPhone', event.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-3" autoComplete="tel" />
            </label>
            <label className="space-y-1.5">
              <span className="text-sm font-bold text-slate-700">Email (optional)</span>
              <input type="email" maxLength={160} value={form.guardianEmail} onChange={(event) => updateForm('guardianEmail', event.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-3" autoComplete="email" />
            </label>
            <label className="space-y-1.5">
              <span className="text-sm font-bold text-slate-700">Enquiry source</span>
              <select value={form.source} onChange={(event) => updateForm('source', event.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3">
                <option>Walk-in</option><option>Phone</option><option>Website</option><option>Referral</option><option>Social media</option><option>Other</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-sm font-bold text-slate-700">Follow-up date</span>
              <input type="date" value={form.followUpDate} onChange={(event) => updateForm('followUpDate', event.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-3" />
            </label>
            <label className="space-y-1.5 md:col-span-2 xl:col-span-3">
              <span className="text-sm font-bold text-slate-700">Address (optional)</span>
              <input maxLength={300} value={form.address} onChange={(event) => updateForm('address', event.target.value)} className="w-full rounded-xl border border-slate-300 px-4 py-3" autoComplete="street-address" />
            </label>
            <label className="space-y-1.5 md:col-span-2 xl:col-span-3">
              <span className="text-sm font-bold text-slate-700">Enquiry notes</span>
              <textarea rows={3} maxLength={2000} value={form.notes} onChange={(event) => updateForm('notes', event.target.value)} className="w-full resize-y rounded-xl border border-slate-300 px-4 py-3" placeholder="Questions, requirements, or next steps" />
            </label>
            <div className="md:col-span-2 xl:col-span-3">
              <button type="submit" disabled={saving !== '' || enquiryState.isLoading} className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-3 font-bold text-white hover:bg-violet-700 disabled:opacity-50">
                {saving === 'form' ? <Loader2 className="animate-spin" size={17} /> : <CheckCircle2 size={17} />}
                {editingId ? 'Save enquiry changes' : 'Save enquiry'}
              </button>
            </div>
          </form>
        </section>

        <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-lg font-black">Enquiry register</h2><p className="text-sm text-slate-500">{enquiryList.length} total enquiries</p></div>
            <div className="flex flex-wrap gap-2">
              <label className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search enquiry" className="rounded-xl border border-slate-300 py-2.5 pl-9 pr-3 text-sm" />
              </label>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm">
                <option value="all">All statuses</option>
                {Object.entries(ENQUIRY_STATUSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          </div>
          {enquiryState.isLoading ? (
            <TableLoadingSkeleton label="Loading enquiries" columns={6} className="overflow-hidden rounded-2xl" />
          ) : !visibleEnquiries.length ? (
            <div className="rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">No enquiries match this view.</div>
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {visibleEnquiries.map((enquiry) => (
                <article key={enquiry.id} className="space-y-3 rounded-2xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div><h3 className="font-black">{enquiry.studentName}</h3><p className="text-sm text-slate-500">Applying for {enquiry.admissionClass}</p></div>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_STYLES[enquiry.status] || STATUS_STYLES.new}`}>{ENQUIRY_STATUSES[enquiry.status] || 'New'}</span>
                  </div>
                  <div className="grid gap-2 text-sm sm:grid-cols-2">
                    <p className="flex items-center gap-2 text-slate-700"><UserPlus className="shrink-0 text-slate-400" size={15} />{enquiry.guardianName}</p>
                    <p className="flex items-center gap-2 text-slate-700"><Phone className="shrink-0 text-slate-400" size={15} />{enquiry.guardianPhone}</p>
                    {enquiry.guardianEmail && <p className="truncate text-slate-600">{enquiry.guardianEmail}</p>}
                    <p className="flex items-center gap-2 text-slate-600"><CalendarDays className="shrink-0 text-slate-400" size={15} />Follow-up: {formatDate(enquiry.followUpDate)}</p>
                  </div>
                  {enquiry.notes && <p className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-sm text-slate-600">{enquiry.notes}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <p className="text-xs text-slate-500">Source: {enquiry.source || 'Other'} · Added {new Date(enquiry.createdAt).toLocaleDateString('en-IN')}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" onClick={() => beginEdit(enquiry)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold hover:bg-slate-50"><Pencil size={13} /> Edit</button>
                      <select aria-label={`Update status for ${enquiry.studentName}`} value={enquiry.status || 'new'} disabled={saving !== ''} onChange={(event) => updateStatus(enquiry, event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold disabled:opacity-50">
                        {Object.entries(ENQUIRY_STATUSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                      {saving === enquiry.id && <Loader2 className="animate-spin text-slate-400" size={14} />}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
};

export default EnquiryForm;
