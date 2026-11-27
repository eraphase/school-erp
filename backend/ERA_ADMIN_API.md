# Era-admin backend contract

Company endpoints use the existing Era-admin cookie session created by
`POST /api/era-admin/login`; include credentials on cross-origin requests.
School registration remains `POST /api/era-admin/register`. Its existing
required fields are unchanged; `address`, `alternatePhone`, and `logoUrl` are
optional. Module IDs returned by `GET /api/era-admin/modules` are the canonical
catalog IDs below. Previously shipped IDs are accepted as registration aliases.

## Catalog and school registry

- `GET /api/era-admin/modules` — active catalog. Prices are INR per month/year;
  all new module prices begin at `0`. Modules include `pageIds`, the admin
  portal pages selected for that module.
- `POST /api/era-admin/modules` — create a module with `{name, description,
  pageIds}`. New modules start at ₹0/month and ₹0/year.
- `PATCH /api/era-admin/modules/:id` — update prices, description, and page
  selection. The mandatory `default` module remains ₹0 and cannot be removed.
- `DELETE /api/era-admin/modules/:id` — archive an unassigned add-on module.
  Modules assigned to a school cannot be archived.
- `GET /api/era-admin/dashboard` — summary, schools, and all modules. Stats
  include `collectedAmount`, `outstandingAmount` (INR) and their exact paise
  integer fields. School records include registry metadata.
- `POST /api/era-admin/schools` — manually add/assign an approved registry
  record. Required JSON: `schoolName`, `adminName`, `adminEmail`, `adminPhone`,
  `city`, `state`, `adminUsername`, and `moduleIds`; optional
  `schoolCode`, `slug`, `billingPeriod`, `address`, `alternatePhone`, `logoUrl`.
  Creates a one-time administrator setup link in `activationUrl`.
- `GET /api/era-admin/schools/:id` — registry record.
- `PUT /api/era-admin/schools/:id/assignment` — set `schoolCode`, `slug`,
  `adminUsername`, `moduleIds`, and optional contact/address/logo fields.
- `POST /api/era-admin/schools/:id/activation-link` — issue a single-use,
  24-hour setup link for an approved school whose administrator is not active.
- `PATCH /api/era-admin/schools/:id` retains the application/subscription and
  quote-refresh behavior.

Canonical module IDs: `default`, `examination`, `student-attendance`,
`faculty-employee-attendance`, `employee-desk`, `faculty-desk`,
`stock-management`, `hostel-management`, and `library-management`.

The Era-admin UI derives selectable page names from the school admin sidebar.
New pages added to that sidebar therefore appear in the module builder. Page
selection is currently catalog metadata; it does not enforce per-school route
or API access in the existing shared ERP.

## Offers

- `GET /api/era-admin/offers` — list offers with acceptance counts.
- `POST /api/era-admin/offers` — create an active offer:
  `{name, description, offerType: "module" | "total", moduleId?,
  discountPercent, startsAt, endsAt}`. Module discounts cannot target the
  mandatory `default` module.
- `PATCH /api/era-admin/offers/:id` — activate or pause an offer with
  `{isActive}`.
- `GET /api/era-admin/offer-acceptances` — school/contact, modules, offer, and
  amount records for completed accepted offers.
- Authenticated school-admin `GET /api/era-school/modules` — assigned and
  available modules plus currently active offers. Module checkout is
  deliberately unavailable while the school's database is not provisioned.

## Company billing

These endpoints use **only** `ERA_ADMIN_RAZORPAY_KEY_ID` and
`ERA_ADMIN_RAZORPAY_KEY_SECRET`; the school fee-collection Razorpay settings are
not read or used.

- `POST /api/era-admin/billing/invoices` — JSON `{schoolId, amount, description?,
  dueAt?}`; amount is INR and supports paise precision.
- `GET /api/era-admin/billing/invoices?schoolId=:uuid` — invoice ledger; the
  school filter is optional.
- `POST /api/era-admin/billing/invoices/:id/orders` — creates a Razorpay order
  for the current outstanding invoice balance; returns the public `keyId`,
  order, and invoice.
- `POST /api/era-admin/billing/verify` — JSON
  `{razorpay_order_id, razorpay_payment_id, razorpay_signature}`. The backend
  verifies the HMAC, retrieves the payment from Razorpay, requires a captured
  INR payment matching the stored order amount, and atomically updates the
  payment ledger and invoice.
- `GET /api/era-admin/billing/payments?invoiceId=:uuid` — payment ledger.

Only verified captured payments count as collected. Outstanding totals exclude
void invoices and subtract captured payment amounts from valid invoices.

## School-admin consent for support

- Company: `POST /api/era-admin/support-requests` with `{schoolId, reason}`;
  `GET /api/era-admin/support-requests`; and
  `POST /api/era-admin/support-requests/:id/close`.
- School portal: authenticated school `admin` at
  `GET /api/era-support/requests` and
  `POST /api/era-support/requests/:id/consent` with
  `{decision: "grant" | "decline"}`.

The portal maps the authenticated admin username to the registry's assigned
`adminUsername`; callers cannot consent for another school. Unanswered requests
expire after one hour, and a grant expires one hour after approval. A grant
records consent only: this backend currently has no support
impersonation/data-access endpoint, and the consent API does not expose school
data.

## Shared-database tenant isolation

All schools use the same PostgreSQL database and schema. An approved school
code resolves to the registry's school ID; authenticated requests bind that ID
to the shared connection pool. Tenant-owned model and relational tables enforce
`school_id` with PostgreSQL `ENABLE` and `FORCE ROW LEVEL SECURITY`. Scoped
unique keys and composite relational foreign keys prevent collisions and
cross-school references. Connections reset their tenant setting before reuse.

Era-admin registry, shared login sessions, and the background email outbox are
control-plane tables and are intentionally not tenant-scoped. The ERP database
role must not be a superuser or have `BYPASSRLS`.

The startup migration backfills existing rows only when there is one
unambiguous school. If there are rows but no school records, it creates a
`LOCAL-LEGACY` registry entry to preserve that data. If multiple schools exist
while old rows have no `school_id`, startup stops rather than guessing which
school owns them. School module checkout and support impersonation remain
separately gated workflows; RLS does not itself enable either feature.
