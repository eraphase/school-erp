import { Download, IdCard as IdCardIcon } from 'lucide-react';
import {
  IdCardStyles,
  ResponsiveIdCardPair,
  exportIdCardsPdf,
  normalizeStaffCard,
} from '../../../components/common/idCardKit';

const ClerkIdCardPage = ({ session = {} }) => {
  const profile = session.clerkProfile || session.profile?.clerkProfile || {};
  const cardRecord = normalizeStaffCard({
    username: session.username,
    displayName: profile.displayName || profile.name || session.displayName,
    profile: {
      clerkProfile: profile,
      email: profile.email || session.email,
      mobile: profile.mobile || profile.phone || session.mobile,
    },
  }, 'clerk');

  return (
    <div className="space-y-6 pb-8 font-sans text-slate-900">
      <IdCardStyles />
      <section className="no-print glass-card rounded-3xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-black">
            <IdCardIcon className="h-5 w-5 text-indigo-600" /> Clerk ID Card
          </h1>
          <p className="mt-1 text-xs font-semibold text-slate-500">Your assigned school identity card.</p>
        </div>
        <button
          type="button"
          onClick={() => exportIdCardsPdf([cardRecord], `${cardRecord.id}-id-card.pdf`)}
          className="inline-flex items-center gap-2 btn-primary rounded-xl px-5 py-3 text-xs font-black"
        >
          <Download className="h-4 w-4" /> Export PDF
        </button>
      </section>
      <section className="glass-card rounded-3xl p-6 flex justify-center">
        <div className="id-print-area w-full pb-2 bg-white">
          <ResponsiveIdCardPair record={cardRecord} />
        </div>
      </section>
    </div>
  );
};

export default ClerkIdCardPage;
