import { createElement } from 'react';
import { AlertTriangle, BookOpenCheck, Check, CircleHelp, KeyRound, Layers3, ShieldCheck, UsersRound } from 'lucide-react';

const steps = [
  {
    title: 'Choose a role template',
    description: 'Teacher, Clerk, and Employee permissions apply to everyone in that portal role. Student has its own role template. Admin remains the trusted owner with full control.',
    icon: UsersRound,
  },
  {
    title: 'Add a job designation when needed',
    description: 'For a job such as Driver, first add Driver as an Employee designation in Employee Management, then create or assign the employee account with that designation. In Transportation Desk, assign that account to its vehicle. This keeps the five portals fixed while allowing flexible duties.',
    icon: KeyRound,
  },
  {
    title: 'Grant only the required modules',
    description: 'For an Employee designation, choose its permission scope and enable only the needed page. No Access hides and blocks it, Read Only allows viewing, and Full Access allows changes supported by that page.',
    icon: Layers3,
  },
  {
    title: 'Delegate an Admin module when needed',
    description: 'For a Teacher or Clerk, use Delegated Admin Modules to grant a specific Admin module as Read Only or Full Access. Admin-only system, finance/payroll, user, and role controls are deliberately excluded.',
    icon: ShieldCheck,
  },
  {
    title: 'Use an individual override sparingly',
    description: 'Select Individual Access and a staff or student account. Enable Custom only for the pages that differ from the role or designation; otherwise leave the page inherited.',
    icon: BookOpenCheck,
  },
];

const accessRules = [
  ['No Access', 'The page is hidden from the sidebar and direct access is denied.'],
  ['Read Only', 'The page can be viewed; write requests are rejected by the server.'],
  ['Full Access', 'The page and its supported actions are available, subject to the user’s data scope.'],
  ['Inherited', 'An individual uses role/designation defaults until a custom override is enabled.'],
];

const RoleManagementInstructionsPage = () => (
  <main className="space-y-6 text-slate-900">
    <header className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50 to-white p-5 sm:p-7">
      <div className="flex items-start gap-3">
        <span className="rounded-xl bg-indigo-100 p-3 text-indigo-700"><CircleHelp className="h-5 w-5" /></span>
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-indigo-600">Roles & Management</p>
          <h1 className="mt-1 text-xl font-black sm:text-2xl">Access setup instructions</h1>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">
            Portals define a person’s identity and core workflow. Role permissions add or remove optional duties inside that portal; they do not turn one portal role into another.
          </p>
        </div>
      </div>
    </header>

    <section className="grid gap-3 lg:grid-cols-2" aria-label="Setup steps">
      {steps.map(({ title, description, icon }, index) => (
        <article key={title} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-sm font-black text-indigo-700">
              {index + 1}
            </span>
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 text-sm font-black">
                {createElement(icon, { className: 'h-4 w-4 text-indigo-600' })} {title}
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">{description}</p>
            </div>
          </div>
        </article>
      ))}
    </section>

    <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
      A delegated module may expose all records and actions available inside that module. Grant only what the person needs; use Individual Access for exceptions. Student/staff rosters, grades, finance/payroll, and user/role controls are not in this delegation catalogue. Employee Driver access remains scoped to vehicles, routes, and students assigned to that employee.
    </p>

    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-sm font-black">What each access level means</h2>
      <div className="mt-3 divide-y divide-slate-100">
        {accessRules.map(([name, description]) => (
          <div key={name} className="grid gap-1 py-3 sm:grid-cols-[150px_1fr] sm:gap-4">
            <span className="text-xs font-black text-slate-800">{name}</span>
            <span className="text-xs leading-relaxed text-slate-600">{description}</span>
          </div>
        ))}
      </div>
    </section>

    <section className="grid gap-4 xl:grid-cols-2">
      <article className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5">
        <h2 className="flex items-center gap-2 text-sm font-black text-emerald-900">
          <Check className="h-4 w-4" /> Example: Driver access
        </h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-xs leading-relaxed text-emerald-950/80">
          <li>Create or select an Employee with the Driver designation.</li>
          <li>Assign the employee to the vehicle in Transportation Management.</li>
          <li>Enable only Transportation Desk for that employee/designation.</li>
          <li>The driver’s transport view is limited to the assigned vehicle, routes, and assigned student roster. It does not grant Student Management or school-wide student search.</li>
        </ol>
      </article>
      <article className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
        <h2 className="flex items-center gap-2 text-sm font-black text-amber-900">
          <AlertTriangle className="h-4 w-4" /> Keep access safe
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-xs leading-relaxed text-amber-950/80">
          <li>Grant the smallest set of pages needed for the person’s work.</li>
          <li>Module access is not a blanket grant to every record. Data visibility is separately restricted where the module supports assigned-record access.</li>
          <li>Some older pages do not yet support record-level scopes. Do not grant those pages to a limited-duty role until their data scope is confirmed.</li>
          <li>After changing access, save and ask the user to reload their portal. Revoking access takes effect on subsequent requests.</li>
        </ul>
      </article>
    </section>

    <aside className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
      <strong className="text-slate-800">Rule of thumb:</strong> Choose the person’s fixed portal first, assign a designation for the job, grant only the needed module, then verify both the visible page and the records it can return.
    </aside>
  </main>
);

export default RoleManagementInstructionsPage;
