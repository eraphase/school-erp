import { useCallback, useEffect, useState } from 'react';
import { BusFront, MapPinned, RefreshCw, Search, UsersRound } from 'lucide-react';
import { apiFetch } from '../../../services/api';
import { TableLoadingSkeleton } from '../../../components/common/LoadingSkeleton';

const DriverTransportPage = () => {
  const [routes, setRoutes] = useState([]);
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const [state, setState] = useState({ isLoading: true, error: '' });

  const load = useCallback(async () => {
    setState({ isLoading: true, error: '' });
    try {
      const query = encodeURIComponent(search.trim());
      const [routeData, studentData] = await Promise.all([
        apiFetch(`/transport/routes?search=${query}`),
        apiFetch(`/transport/students?search=${query}`),
      ]);
      setRoutes(Array.isArray(routeData.routes) ? routeData.routes : []);
      setStudents(Array.isArray(studentData.students) ? studentData.students : []);
      setState({ isLoading: false, error: '' });
    } catch (error) {
      setState({
        isLoading: false,
        error: error.message || 'Assigned transport details could not be loaded.',
      });
    }
  }, [search]);

  useEffect(() => {
    load();
  }, [load, reloadToken]);

  return (
    <main className="space-y-5 text-slate-900">
      <header className="glass-card flex flex-col gap-4 rounded-3xl p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-black">
            <BusFront className="h-5 w-5 text-indigo-600" /> My Transport Routes
          </h1>
          <p className="mt-1 text-xs font-semibold text-slate-500">
            Only vehicles, routes, and assigned student pickup details are shown.
          </p>
        </div>
        <div className="flex gap-2">
          <label className="relative block w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search assigned routes or students"
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-xs outline-none focus:border-indigo-400"
            />
          </label>
          <button
            type="button"
            onClick={() => setReloadToken((token) => token + 1)}
            disabled={state.isLoading}
            className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 disabled:opacity-50"
            aria-label="Refresh assigned routes"
          >
            <RefreshCw className={`h-4 w-4 ${state.isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {state.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
          {state.error}
        </p>
      )}

      {state.isLoading ? (
        <TableLoadingSkeleton label="Loading your assigned routes" columns={4} className="overflow-hidden" />
      ) : routes.length === 0 ? (
        <section className="glass-card rounded-3xl p-10 text-center">
          <BusFront className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-sm font-bold text-slate-600">
            {search.trim() ? 'No assigned routes match this search.' : 'No active vehicle or routes are assigned to your account.'}
          </p>
          <p className="mt-1 text-xs text-slate-500">Contact the school administrator if this does not look right.</p>
        </section>
      ) : (
        <section className="grid gap-4 xl:grid-cols-2">
          {routes.map((route) => {
            const routeStudents = students.filter((student) => student.route_id === route.id);
            return (
              <article key={route.id} className="glass-card overflow-hidden rounded-3xl">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200/70 p-5">
                  <div>
                    <h2 className="text-base font-black">{route.name}</h2>
                    <p className="mt-1 text-[11px] font-semibold text-slate-500">{route.route_code || 'Route code not set'}</p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-[10px] font-black text-indigo-700">
                    <BusFront className="h-3.5 w-3.5" /> {route.vehicle_number || 'Vehicle'}
                  </span>
                </div>
                <div className="grid gap-3 p-5 sm:grid-cols-2">
                  <div className="rounded-xl bg-white/70 p-3">
                    <p className="text-[10px] font-black uppercase tracking-wide text-slate-500">Route</p>
                    <p className="mt-1 text-xs font-bold">{route.start_point || 'Start not set'} → {route.end_point || 'End not set'}</p>
                  </div>
                  <div className="rounded-xl bg-white/70 p-3">
                    <p className="text-[10px] font-black uppercase tracking-wide text-slate-500">Assigned roster</p>
                    <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-bold">
                      <UsersRound className="h-3.5 w-3.5 text-indigo-600" /> {routeStudents.length} students
                    </p>
                  </div>
                  {route.pickup_points && (
                    <div className="rounded-xl bg-white/70 p-3 sm:col-span-2">
                      <p className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wide text-slate-500">
                        <MapPinned className="h-3.5 w-3.5" /> Pickup points
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-xs font-semibold text-slate-700">{route.pickup_points}</p>
                    </div>
                  )}
                </div>
                <div className="border-t border-slate-200/70 p-5">
                  <h3 className="mb-3 text-xs font-black">Assigned students</h3>
                  {routeStudents.length === 0 ? (
                    <p className="text-xs text-slate-500">No active student assignments on this route.</p>
                  ) : (
                    <ul className="divide-y divide-slate-200/70">
                      {routeStudents.map((student) => (
                        <li key={student.username} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                          <span>
                            <span className="block text-xs font-bold">{student.student_name || student.username}</span>
                            <span className="mt-0.5 block text-[10px] text-slate-500">{student.username}</span>
                          </span>
                          <span className="text-right text-[11px] font-semibold text-slate-600">
                            {student.pickup_point || 'Pickup point not set'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
};

export default DriverTransportPage;
