import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock3, LockKeyhole, Sparkles } from 'lucide-react';
import { apiFetch } from '../../components/common/api';
import { PageLoadingSkeleton } from '../../components/common/LoadingSkeleton';

const money = (value) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
}).format(Number(value) || 0);

const dateLabel = (value) => new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
}).format(new Date(value));

export default function ModuleMarketplace() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    apiFetch('/era-school/modules')
      .then((result) => {
        if (active) {
          setData(result);
          setError('');
        }
      })
      .catch((reason) => {
        if (active) setError(reason.message);
      });
    return () => { active = false; };
  }, [retry]);

  if (!data && !error) {
    return <PageLoadingSkeleton label="Loading school modules" />;
  }

  if (error) {
    return (
      <section className="glass-card rounded-2xl border border-amber-200 p-6">
        <div className="flex items-start gap-3 text-amber-900">
          <AlertCircle size={20} className="mt-0.5 shrink-0" />
          <div><h1 className="text-sm font-black">School module marketplace unavailable</h1><p className="mt-2 text-xs font-semibold">{error}</p></div>
        </div>
        <button type="button" onClick={() => setRetry((current) => current + 1)} className="mt-4 rounded-xl bg-slate-900 px-4 py-2 text-xs font-black text-white">Try again</button>
      </section>
    );
  }

  const moduleOffers = new Map(
    (data.offers || [])
      .filter((offer) => offer.offerType === 'module')
      .map((offer) => [offer.moduleId, offer])
  );

  return (
    <div className="space-y-5">
      <section className="glass-card rounded-2xl border border-slate-200 p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-indigo-600">School modules</p>
            <h1 className="mt-1 text-xl font-black text-slate-950">Modules for {data.school.name}</h1>
            <p className="mt-2 text-xs font-semibold text-slate-600">School ID: {data.school.schoolCode || data.school.id}</p>
          </div>
          <span className="rounded-full bg-indigo-50 px-3 py-1.5 text-[10px] font-black text-indigo-800">
            {data.modules.filter((module) => module.isPurchased).length} active
          </span>
        </div>
        <div role="status" className="mt-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950">
          <LockKeyhole size={17} className="mt-0.5 shrink-0" />
          <div><b className="text-xs font-black">Purchases are not enabled for this portal yet</b><p className="mt-1 text-xs font-semibold leading-relaxed">{data.purchaseMessage}</p></div>
        </div>
      </section>

      {(data.offers || []).length > 0 && (
        <section className="glass-card rounded-2xl border border-slate-200 p-5 sm:p-7">
          <h2 className="flex items-center gap-2 text-sm font-black text-slate-900"><Sparkles size={17} className="text-indigo-600" /> Current offers</h2>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {data.offers.map((offer) => (
              <article key={offer.id} className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-4">
                <b className="text-xs font-black text-slate-900">{offer.name}</b>
                <p className="mt-1 text-xs font-semibold text-slate-600">{offer.description || (offer.offerType === 'total' ? 'Discount on the total plan' : `Discount on ${data.modules.find((module) => module.id === offer.moduleId)?.name || 'a module'}`)}</p>
                <span className="mt-3 inline-flex rounded-full bg-white px-2.5 py-1 text-[10px] font-black text-indigo-700">{offer.discountPercent}% off</span>
                <p className="mt-2 flex items-center gap-1 text-[10px] font-bold text-slate-500"><Clock3 size={12} /> Valid until {dateLabel(offer.endsAt)}</p>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="grid gap-4 xl:grid-cols-2">
        {data.modules.map((module) => {
          const offer = moduleOffers.get(module.id);
          const monthlyPriceAfterOffer = offer
            ? module.monthlyPrice * (1 - offer.discountPercent / 100)
            : module.monthlyPrice;
          const yearlyPriceAfterOffer = offer
            ? module.yearlyPrice * (1 - offer.discountPercent / 100)
            : module.yearlyPrice;
          return (
            <article key={module.id} className="glass-card rounded-2xl border border-slate-200 p-5 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-black text-slate-900">{module.name}</h2>
                  <p className="mt-1 text-xs font-semibold leading-relaxed text-slate-600">{module.description}</p>
                </div>
                {module.isPurchased
                  ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-black text-emerald-800"><CheckCircle2 size={13} /> Purchased</span>
                  : module.isMandatory
                    ? <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-black text-slate-700">Required</span>
                    : <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-black text-amber-800">Available</span>}
              </div>
              <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <b className="text-lg font-black text-slate-950">{money(monthlyPriceAfterOffer)}<span className="text-[10px] font-bold text-slate-500"> / month</span></b>
                <span className="text-xs font-semibold text-slate-500">{money(yearlyPriceAfterOffer)} / year</span>
                {offer && <span className="text-[10px] font-black text-emerald-700">{offer.discountPercent}% off · {offer.name}</span>}
              </div>
              {module.pageIds?.length > 0 && <p className="mt-3 text-[10px] font-semibold leading-relaxed text-slate-500">Includes: {module.pageIds.join(', ')}</p>}
              <button type="button" disabled={!data.canPurchase || module.isPurchased || module.isMandatory} className="mt-4 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-black text-white disabled:cursor-not-allowed disabled:opacity-50">
                {module.isPurchased ? 'Already active' : module.isMandatory ? 'Included by default' : 'Purchase module'}
              </button>
            </article>
          );
        })}
      </section>
      {(data.offers || []).some((offer) => offer.offerType === 'total') && (
        <p className="rounded-xl border border-slate-200 bg-white/70 p-4 text-xs font-semibold text-slate-600">
          A total-plan discount is applied at checkout. No payment is taken until checkout is supported for this school portal.
        </p>
      )}
    </div>
  );
}
