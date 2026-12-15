import React, { useEffect, useMemo, useState } from 'react';
import { Download, IdCard as IdCardIcon, Printer, Save, Search, UsersRound } from 'lucide-react';
import { apiFetch } from '../../../components/common/api';
import { useMasterData, sortClassNames } from '../../../components/common/masterData';
import { saveModuleState, useModuleState } from '../../../components/common/moduleState';
import {
  ID_CARD_SETTINGS_NAMESPACE,
  ID_CARD_SCHOOL_NAME_FONT_SIZE,
  IdCardStyles,
  ResponsiveIdCardPair,
  exportIdCardsPdf,
  normalizeStaffCard,
  normalizeStudentCard,
} from '../../../components/common/idCardKit';

const roleTabs = [
  ['students', 'Students'],
  ['teachers', 'Faculty'],
  ['clerks', 'Clerks'],
  ['employees', 'Employees'],
  ['admins', 'Admins'],
];

const roleLabels = Object.fromEntries(roleTabs);

const IdCardWorkspacePage = ({ initialRole = 'students', fixedRole = '' }) => {
  const masterData = useMasterData();
  const [userState, setUserState] = useState({ users: [], isLoading: true, error: '' });
  const users = userState.users;
  const [role, setRole] = useState(initialRole);
  const activeRole = fixedRole || role;
  const [classFilter, setClassFilter] = useState('all');
  const [selectedId, setSelectedId] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [idCardSettings, , { isLoading: isSettingsLoading, error: settingsLoadError }] = useModuleState(
    ID_CARD_SETTINGS_NAMESPACE,
    {}
  );
  const savedFontSize = idCardSettings?.schoolNameFontSize;
  const [fontSizeDraft, setFontSizeDraft] = useState(ID_CARD_SCHOOL_NAME_FONT_SIZE.default);
  const [isSavingFontSize, setIsSavingFontSize] = useState(false);
  const [fontSizeMessage, setFontSizeMessage] = useState('');
  const [fontSizeError, setFontSizeError] = useState('');

  useEffect(() => {
    if (!isSettingsLoading) {
      setFontSizeDraft(
        Number.isInteger(savedFontSize) &&
          savedFontSize >= ID_CARD_SCHOOL_NAME_FONT_SIZE.min &&
          savedFontSize <= ID_CARD_SCHOOL_NAME_FONT_SIZE.max
          ? savedFontSize
          : ID_CARD_SCHOOL_NAME_FONT_SIZE.default
      );
    }
  }, [isSettingsLoading, savedFontSize]);

  async function saveSchoolNameFontSize() {
    setIsSavingFontSize(true);
    setFontSizeMessage('');
    setFontSizeError('');
    try {
      await saveModuleState(ID_CARD_SETTINGS_NAMESPACE, {
        ...idCardSettings,
        schoolNameFontSize: fontSizeDraft,
      });
      setFontSizeMessage('School name font size saved.');
    } catch (error) {
      setFontSizeError(error.message || 'School name font size could not be saved.');
    } finally {
      setIsSavingFontSize(false);
    }
  }

  useEffect(() => {
    let mounted = true;
    apiFetch('/auth/users')
      .then((payload) => mounted && setUserState({
        users: Array.isArray(payload) ? payload : [],
        isLoading: false,
        error: '',
      }))
      .catch((error) => mounted && setUserState({
        users: [],
        isLoading: false,
        error: error.message || 'User records could not be loaded.',
      }));
    return () => {
      mounted = false;
    };
  }, []);

  const records = useMemo(() => {
    if (activeRole === 'students') return masterData.students.map(normalizeStudentCard);
    if (activeRole === 'teachers') return masterData.teachers.map((teacher, index) => normalizeStaffCard(teacher, 'teacher', index));
    if (activeRole === 'clerks') return masterData.clerks.map((clerk, index) => normalizeStaffCard(clerk, 'clerk', index));
    if (activeRole === 'employees') return users.filter((user) => user.role === 'employee').map((user, index) => normalizeStaffCard(user, 'employee', index));
    return users.filter((user) => user.role === 'admin').map((user, index) => normalizeStaffCard(user, 'admin', index));
  }, [activeRole, masterData.clerks, masterData.students, masterData.teachers, users]);

  const classNames = useMemo(
    () => sortClassNames(records.filter((record) => record.type === 'student').map((record) => record.primaryLine.split('-')[0])),
    [records]
  );

  const visibleRecords = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return records.filter((record) => {
      const classMatch = activeRole !== 'students' || classFilter === 'all' || record.primaryLine.startsWith(classFilter);
      const haystack = [record.displayName, record.id, record.roleLabel, record.primaryLine].join(' ').toLowerCase();
      return classMatch && (!query || haystack.includes(query));
    });
  }, [activeRole, classFilter, records, searchTerm]);

  const activeRecord =
    records.find((record) => record.id === selectedId) ||
    visibleRecords[0] ||
    records[0] ||
    null;

  const fileBase = `era-phase-${activeRole}-${classFilter === 'all' ? 'all' : classFilter.toLowerCase().replace(/\s+/g, '-')}-id-cards`;
  const needsUserRecords = activeRole === 'employees' || activeRole === 'admins';

  return (
    <div className="space-y-6 p-6 font-sans text-slate-900">
      <IdCardStyles />
      <section className="no-print glass-card rounded-2xl p-5 animate-fadeInUp">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-black uppercase tracking-widest flex items-center gap-2">
              <IdCardIcon className="w-5 h-5 text-indigo-500" /> {fixedRole ? `${roleLabels[activeRole]} ID Cards` : 'ID Card Generation'}
            </h2>
            <p className="text-xs text-slate-500 font-semibold mt-1">
              {fixedRole
                ? `Generate ${roleLabels[activeRole].toLowerCase()} ID cards from live ERP records.`
                : 'Generate student, faculty, clerk, employee and admin cards from live ERP records.'}
              {' '}Principal signature is removed.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => exportIdCardsPdf(activeRecord ? [activeRecord] : [], `${activeRecord?.id || 'single'}-id-card.pdf`)}
              disabled={!activeRecord}
              className="inline-flex items-center gap-2 rounded-lg btn-ghost px-4 py-2 text-xs font-black disabled:opacity-50"
            >
              <Download className="w-4 h-4" /> Export Selected PDF
            </button>
            <button
              type="button"
              onClick={() => exportIdCardsPdf(visibleRecords, `${fileBase}.pdf`)}
              disabled={!visibleRecords.length}
              className="inline-flex items-center gap-2 rounded-lg btn-primary px-4 py-2 text-xs font-black disabled:opacity-50"
            >
              <Printer className="w-4 h-4" /> Generate All Visible
            </button>
          </div>
        </div>
      </section>
      {needsUserRecords && userState.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
          Admin and employee identities could not be loaded: {userState.error}
        </p>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <aside className="no-print xl:col-span-4 glass-card rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-100/80 space-y-3">
            {!fixedRole && (
              <div className="flex glass-soft rounded-xl p-1">
                {roleTabs.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setRole(id);
                      setClassFilter('all');
                      setSelectedId('');
                    }}
                    className={`flex-1 px-3 py-2 rounded-lg text-[11px] font-black transition ${
                      role === id ? 'btn-primary' : 'text-slate-500 hover:bg-white/60'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {activeRole === 'students' && (
              <select
                value={classFilter}
                onChange={(event) => {
                  setClassFilter(event.target.value);
                  setSelectedId('');
                }}
                className="w-full rounded-xl bg-white/60 border border-white/80 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 outline-none transition-all px-3 py-2 text-xs font-bold"
              >
                <option value="all">All Classes</option>
                {classNames.map((className) => (
                  <option key={className} value={className}>{className}</option>
                ))}
              </select>
            )}
            <div className="relative bg-white/60 rounded-xl border border-white/80 focus-within:border-indigo-400 focus-within:ring-4 focus-within:ring-indigo-100 transition-all flex items-center px-3 py-2">
              <Search className="w-4 h-4 text-slate-500 mr-2" />
              <input
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Search name, ID, class, role"
                className="bg-transparent outline-none text-xs font-semibold w-full"
              />
            </div>
          </div>

          <div className="max-h-[68vh] overflow-y-auto divide-y divide-slate-100/80">
            {visibleRecords.map((record) => (
              <button
                key={record.id}
                type="button"
                onClick={() => setSelectedId(record.id)}
                className={`w-full text-left p-4 transition flex items-center gap-3 ${
                  activeRecord?.id === record.id ? 'bg-indigo-50/70' : 'hover:bg-white/60'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 text-white shadow-md shadow-indigo-500/25 flex items-center justify-center shrink-0">
                  <UsersRound className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-black truncate">{record.displayName}</p>
                  <p className="text-[10px] text-slate-500 font-semibold truncate">
                    {record.id} - {record.primaryLine || record.roleLabel}
                  </p>
                </div>
              </button>
            ))}
            {!visibleRecords.length && (!needsUserRecords || !userState.isLoading) && (
              <div className="p-8 text-center text-[10px] font-black uppercase tracking-widest text-neutral-400">
                No synced identities found.
              </div>
            )}
            {needsUserRecords && userState.isLoading && (
              <div className="p-8 text-center text-xs font-semibold text-neutral-500">
                Loading user identities…
              </div>
            )}
          </div>
        </aside>

        <main className="xl:col-span-8 glass-card rounded-2xl p-6">
          <section className="no-print mb-5 rounded-2xl border border-slate-200 bg-white/70 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <label htmlFor="id-card-school-name-size" className="text-sm font-black text-slate-800">
                  School name font size
                </label>
                <p className="mt-1 text-[11px] font-semibold text-slate-500">
                  Applies to both sides of the card and exported PDFs.
                </p>
              </div>
              <span className="text-sm font-black tabular-nums text-indigo-700">{fontSizeDraft}px</span>
            </div>
            <input
              id="id-card-school-name-size"
              type="range"
              min={ID_CARD_SCHOOL_NAME_FONT_SIZE.min}
              max={ID_CARD_SCHOOL_NAME_FONT_SIZE.max}
              step="1"
              value={fontSizeDraft}
              onChange={(event) => {
                setFontSizeDraft(Number(event.target.value));
                setFontSizeMessage('');
                setFontSizeError('');
              }}
              disabled={isSettingsLoading || isSavingFontSize}
              className="mt-3 w-full accent-indigo-600 disabled:opacity-50"
            />
            {(fontSizeError || settingsLoadError) && (
              <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">
                {fontSizeError || settingsLoadError}
              </p>
            )}
            {fontSizeMessage && (
              <p role="status" className="mt-2 text-xs font-semibold text-emerald-700">{fontSizeMessage}</p>
            )}
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={saveSchoolNameFontSize}
                disabled={isSettingsLoading || isSavingFontSize || fontSizeDraft === savedFontSize}
                className="inline-flex items-center gap-2 rounded-xl btn-primary px-4 py-2 text-xs font-black disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Save className="h-4 w-4" /> {isSavingFontSize ? 'Saving…' : 'Save size'}
              </button>
            </div>
          </section>
          {activeRecord ? (
            <div className="id-print-area flex justify-center pb-2">
              <ResponsiveIdCardPair record={activeRecord} />
            </div>
          ) : (
            <div className="h-80 flex items-center justify-center text-xs font-black text-neutral-400 uppercase tracking-widest">
              Add ERP users to generate ID cards.
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default IdCardWorkspacePage;
