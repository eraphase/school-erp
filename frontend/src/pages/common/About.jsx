import React from 'react';
import {
  Info,
  Code,
  Calendar,
  User,
  GraduationCap,
  Heart,
} from 'lucide-react';

const details = [
  { label: 'Version', value: '1.0.0', icon: Info },
  { label: 'Release Date', value: '05 July 2026', icon: Calendar },
  { label: 'Company', value: 'Era Phase', icon: User },
];

const About = () => {
  return (
    <div className="w-full max-w-4xl mx-auto p-4 sm:p-6 space-y-5">
      {/* Header card */}
      <div className="relative overflow-hidden rounded-3xl border border-blue-100 bg-white p-6 sm:p-8 shadow-[0_20px_60px_rgba(37,99,235,0.12)]">
        <div className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full bg-blue-100/70 blur-3xl" />

        <div className="relative flex items-start gap-5">
          <div className="w-16 h-16 shrink-0 rounded-2xl bg-blue-600 flex items-center justify-center shadow-lg shadow-blue-600/25">
            <GraduationCap className="w-8 h-8 text-white" strokeWidth={2} />
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-blue-600 mb-1.5">
              <Info className="w-3.5 h-3.5" />
              About Us
            </div>
            <h1 className="text-2xl font-black tracking-tight text-slate-950">
              Era Phase ERP
            </h1>
            <p className="mt-3 text-slate-600 text-sm leading-relaxed max-w-2xl">
              A unified school management platform by Era Phase that connects admins, clerks,
              teachers, and students. From admissions, attendance, examinations,
              and finance to timetables, notices, and digital documents — the platform
              brings school operations into one modern portal.
            </p>
          </div>
        </div>
      </div>

      {/* Company highlight */}
      <div className="rounded-3xl border border-slate-200 bg-slate-950 p-6 flex items-center gap-4 shadow-sm">
        <div className="w-12 h-12 shrink-0 rounded-2xl bg-blue-600 flex items-center justify-center">
          <Code className="w-6 h-6 text-white" strokeWidth={2} />
        </div>
        <div>
          <p className="text-[12px] font-semibold uppercase tracking-wider text-blue-300">
            Company
          </p>
          <p className="text-xl font-black text-white">Era Phase</p>
        </div>
      </div>

      {/* Details grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {details.map(({ label, value, icon: Icon }) => (
          <div
            key={label}
            className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5 flex items-center gap-4"
          >
            <div className="w-10 h-10 shrink-0 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center">
              {React.createElement(Icon, { className: 'w-5 h-5 text-blue-600', strokeWidth: 2 })}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {label}
              </p>
              <p className="text-sm font-bold text-slate-900 truncate" title={value}>
                {value}
              </p>
            </div>
          </div>
        ))}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-center gap-1.5 text-[13px] text-slate-400 pt-2">
        <span>© 2026 Era Phase</span>
        <span className="text-slate-300">·</span>
        <span className="inline-flex items-center gap-1">
          Built by <Heart className="w-3.5 h-3.5 text-rose-400 fill-rose-400" /> Era Phase
        </span>
      </div>
    </div>
  );
};

export default About;
