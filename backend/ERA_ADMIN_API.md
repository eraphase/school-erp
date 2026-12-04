# Era-admin backend contract

Company endpoints use the existing Era-admin cookie session created by
`POST /api/era-admin/login`; include credentials on cross-origin requests.
The company-admin-reviewed registry endpoint remains `POST /api/era-admin/register`;
self-service school checkout is documented below.
Module IDs returned by `GET /api/era-admin/modules` are the canonical catalog
IDs. Previously shipped IDs are accepted as registration aliases.

## Self-service school signup

These public routes are rate-limited and use only
`ERA_ADMIN_RAZORPAY_KEY_ID` / `ERA_ADMIN_RAZORPAY_KEY_SECRET`:

- `GET /api/era-admin/signup/config` — returns the registration URL used by the
  school login page. Set `ERA_ADMIN_ORIGIN` to the company portal origin.
- `GET /api/era-admin/signup/packages` — returns Essential (₹9,999, admin and
  clerk portals), Premium (₹14,000, admin/clerk/student/teacher portals with
  AI Assistant and all modules except Employee Desk), and Ultimate (₹17,999,
  all portals and full ERP) with included modules.
- `POST /api/era-admin/signup/orders` — validates administrator/school details
  and creates a 30-minute Razorpay order. The server chooses the amount and
  stores the administrator password only as a salted hash.
- `POST /api/era-admin/signup/verify` — accepts Razorpay's order, payment, and
  signature fields. The backend verifies the HMAC and confirms the captured
  INR payment with Razorpay before creating the school, current academic
  session, administrator, and session membership. A successful response
  contains a short-lived, single-use `handoffToken`; pass it to the ERP login
  page in the URL fragment, not as a query parameter or an auth JWT.

Membership covers one academic session. A school must purchase or renew a
package before moving student data into its next session. Non-included
modules remain visible but are locked in the portal, and the backend denies
their module APIs for that school/session. Existing registry schools retain
their existing access unless `membership_required` is explicitly enabled.

Authenticated session routes allow both admins and clerks to start and verify
renewal orders. `POST /api/academic-sessions/next/orders` creates the order,
`POST /api/academic-sessions/next/verify` marks a captured payment verified,
and `POST /api/academic-sessions/next` requires the paid `membershipOrderId`
before moving data for membership-enabled schools.

The authenticated school-admin profile displays the assigned `schoolCode` and
registry `schoolId` from `GET /api/auth/session`. Only the admin can change
their own login ID with `PATCH /api/auth/profile/username`, supplying the new
username (with or without the `ADM-` prefix) and current password. The backend
retains the required `ADM-` prefix and updates the school registry mapping.
The admin can check `GET /api/auth/profile/school-code-availability?code=...`
before changing it with `PATCH /api/auth/profile/school-code` and
`{schoolCode, currentPassword}`. Codes are case-insensitively unique; the save
checks again atomically and updates the login code for the entire school.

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

## Password recovery

`POST /api/auth/forgot-password` accepts a school code and linked email address.
For a matching active account, a PostgreSQL trigger queues an encrypted
single-use reset-link email in the durable outbox. A backend worker delivers it
through Gmail SMTP; the link expires after 30 minutes. The response does not
disclose whether an account exists. `POST /api/auth/reset-password` accepts the
school code, link token, and new password; successful resets revoke existing
sessions.

Set `PUBLIC_APP_URL` (or `FRONTEND_URL`) to the canonical HTTPS frontend origin
so recovery links open the correct deployment. Configure `GMAIL_SMTP_USER` and
`GMAIL_SMTP_APP_PASSWORD` in the backend environment. Gmail SMTP requires an
App Password; the normal Google account password must not be used. Reset-token
hashes are stored in a school-scoped PostgreSQL table protected by row-level
security.

## Shared-database tenant isolation

All schools use the same PostgreSQL database and schema. An approved school
code resolves to the registry's school ID; authenticated requests bind that ID
to the shared connection pool. Tenant-owned model and relational tables enforce
`school_id` with PostgreSQL `ENABLE` and `FORCE ROW LEVEL SECURITY`. Scoped
unique keys and composite relational foreign keys prevent collisions and
cross-school references. Connections reset their tenant setting before reuse.

Era-admin registry, shared login sessions, and email outboxes are control-plane
tables and are intentionally not tenant-scoped. Password reset outbox payloads
are encrypted before the PostgreSQL trigger copies them from the tenant-scoped
reset-token table. The ERP database role must not be a superuser or have
`BYPASSRLS`.

The startup migration backfills existing rows only when there is one
unambiguous school. If there are rows but no school records, it creates a
`LOCAL-LEGACY` registry entry to preserve that data. If multiple schools exist
while old rows have no `school_id`, startup stops rather than guessing which
school owns them. School module checkout and support impersonation remain
separately gated workflows; RLS does not itself enable either feature.
