# ERA Admin

The app is split into an independent React/Tailwind frontend and an Express
backend. The backend uses two PostgreSQL databases:

- `era-admin-school`: authorized email allowlist, one-time code challenges, and
  revocable login sessions.
- The existing School ERP database: a separate read-only connection for future
  team-access lookups and other approved read-only queries. No ERP records are
  copied into the admin database.
- The School ERP's private administrator API: used by School / Tenant
  Management for authorized ERP writes and school-scoped operations. The
  read-only ERP connection is never used for writes.

## Database setup

1. In Neon, create a PostgreSQL database named `era-admin-school`.
2. Create a dedicated runtime role for the admin API. Give it `CONNECT` on the
   database and `USAGE` on `public`. The migration command grants it `SELECT`
   access to the authorized-email allowlist and only the required
   `SELECT`/`INSERT`/`UPDATE`/`DELETE` access to OTP and session tables.
3. Keep the database owner/migration connection separate from the runtime
   connection. The owner URL is used only for migrations and adding/removing
   authorized emails; do not deploy it with the API.
4. Configure `SCHOOL_ERP_DATABASE_URL` with a dedicated read-only ERP database
   role. Do not use a superuser or a role with `BYPASSRLS`. ERP requests run in
   read-only transactions with a statement timeout as an additional safeguard.
5. Configure the private administrator API connection in both backend
   environments. Set `ERA_PHASE_ADMIN_API_KEY` in the root ERP backend and the
   same independently generated 32-byte random key as
   `SCHOOL_ERP_ADMIN_API_KEY` in `era-admin/backend`. Set
   `SCHOOL_ERP_ADMIN_API_URL` to the root ERP service endpoint; the local
   default is `http://localhost:5001/api/era-phase-administrator`. Production
   deployments must use HTTPS. Never put this key in a frontend environment.

Neon database creation and credentials must be completed in your Neon account;
this repository contains no database credentials.

## Local setup

Generate independent secrets in PowerShell:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

In `backend`, copy `.env.example` to `.env` and set both database URLs, the
migration URL, the two generated secrets, `CLIENT_ORIGIN`, and the selected
email provider's settings. The default `EMAIL_PROVIDER=smtp` uses Gmail SMTP
and requires a Google App Password (never your normal Gmail password). To use
Resend instead, set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and `EMAIL_FROM`
to a verified sender address. Generate a separate service key and set it in
both the root School ERP backend `.env` (`ERA_PHASE_ADMIN_API_KEY`) and this
backend's `.env` (`SCHOOL_ERP_ADMIN_API_KEY`). Keep `.env` files private and
out of version control.

```powershell
Set-Location era-admin\backend
Copy-Item .env.example .env
npm install
npm run db:migrate
npm run admin:bootstrap-owner -- admin@example.com Parv Chaturvedi
npm run dev
```

Run `admin:bootstrap-owner` once after the migration, replacing the example
with the existing authorized account's email and the initial owner's name. It
creates or activates that employee and assigns the protected Platform Owner
role. The Platform Owner role receives all registered permissions in the Admin
UI and API. Do not use an employee ID to sign in. `admin:add-email` is for allowing
additional email accounts; there is no public registration endpoint or
registration page. Use `npm run admin:add-email -- admin@example.com` to allow
additional accounts, or update `public.era_admin_allowed_emails` using the
migration/admin database credentials to add or disable email access.

In another terminal, copy `frontend/.env.example` to `frontend/.env.local`,
then start the Vite app:

```powershell
Set-Location era-admin\frontend
Copy-Item .env.example .env.local
npm install
npm run dev
```

Tailwind is imported from its package entrypoint in `src/main.jsx`; no custom
stylesheet is used. Frontend environment variables are public and must never
contain secrets. The frontend uses browser-history routes such as `/dashboard`,
`/team-access-management`, and `/school-tenant-management`. Configure the
frontend host to serve `index.html` for SPA paths so direct links and refreshes
continue to work.

## Sign-in and security

- **Subscription Desk → Module Planning** defines one module with a separate
  page selection for each school portal role; a page can belong to only one
  module within that role. The reserved Default module's page assignments can
  also be configured, but it cannot be archived or deleted. Unused custom
  modules can be archived or permanently deleted; permanent deletion is
  blocked while schools, plans, templates, features, or offers reference them.
  Subscription templates then grant planned modules per role instead of
  maintaining page lock lists. Exactly one active template is marked as the
  default; the first template becomes default automatically, new-school
  assignment preselects it, and it cannot be archived until another template
  replaces it. These definitions are stored in the School ERP control database
  through the private administrator API.
- Sign-in accepts an email only when it is on the admin database allowlist.
  The response does not reveal whether an email is registered.
- One-time codes are generated with cryptographic randomness, stored only as
  keyed hashes, expire after five minutes, allow five verification attempts,
  and have a one-minute resend cooldown.
- OTP request and verification endpoints are rate-limited. Codes are single-use.
- Successful sign-in uses an eight-hour JWT in an `HttpOnly` cookie; server-side
  session records allow logout/revocation. Production cookies are `Secure`.
- Exact-origin CORS, an Origin plus custom-header CSRF check, Helmet headers,
  bounded JSON bodies, and generic API errors are enabled.
- Team & Access Management uses database-backed employee roles and granular
  permissions. Invitations continue to use the existing email + OTP sign-in.
- School / Tenant Management uses the existing `era_schools` tenant IDs and a
  private service-to-service API for writes. Its additive ERP schema migration
  runs when the root backend starts; run `npm run db:migrate` in this app to
  register the new employee permissions.
- Tenant lifecycle restrictions are enforced by the ERP tenant resolver.
  Offboarding requires a different employee to approve and archives the school
  without deleting ERP data. Branch records are metadata only; they do not
  provide branch-level data isolation. Custom-domain DNS verification confirms
  ownership but does not configure hosting or domain routing.
- The configuration page labels timezone and locale as metadata because the
  current ERP runtime does not enforce those settings. Usage and user counts
  are read from each tenant under its existing RLS context.
- Data Management & Migration implements an internal, school-scoped Data
  Requests workflow and a live School User Data lookup. Entering a school code
  reads the school ERP through its authenticated tenant-scoped service; no user
  records are copied into the Admin database. The user list is paginated, and
  detailed CSV export requires `data_migration.school_users.view` and
  `data_migration.school_users.export`, plus an active school access grant at
  `export` level. The CSV keeps nested profile
  fields in `profile_json` while omitting passwords, authentication tokens,
  biometric values, and embedded photos. User-list views and export requests
  are written to the Admin activity log. Request metadata and its append-only
  activity trail are stored in the Admin database; school and branch choices
  are read from the ERP database using the read-only connection. The Data
  Requests workflow itself does not yet import, edit, export, merge, back up,
  or restore ERP records, and it does not accept requests submitted from the
  school portal. The separate Request Categories page requires
  `data_migration.data_requests.configure`; authorized
  administrators can maintain categories, approval requirements, active state,
  and ordering, with changes written to the Admin audit log. Apply the Admin
  migration with `npm run db:migrate` before using these pages. Request
  navigation pages are filtered views of the same records: Pending includes
  new, verification, approval-pending, approved, and on-hold states; In Progress
  includes collection, processing, validation, execution, and verification.
- Data Audit is read-only and shows recorded Data Request, category
  configuration, and School User Data activity, restricted by the employee's
  Data Management school access. Other import/export audit and ERP record-level
  change history will remain empty until their underlying workflows are implemented.
- Read-only ERP queries must continue to use the dedicated read-only pool.
  The authenticated `/api/erp/health` endpoint checks connectivity only.

## Production deployment (Vercel + Render)

This deploys only ERA Admin. It does not deploy or change the School ERP
backend. The already-published ERP must expose the private
`/api/era-phase-administrator` endpoints over HTTPS and accept the matching
service key; otherwise school-management and live school-user features will
not work.

### Render API

1. In Render, create a **Web Service** (not a Blueprint) from this repository
   and select the `main` branch. Set **Root Directory** to `era-admin/backend`,
   **Build Command** to `npm ci`, **Start Command** to `npm start`, and health
   check path to `/api/health`.
2. Set these environment values in Render:
   - `ERA_ADMIN_DATABASE_URL`: runtime role for the separate ERA Admin database.
   - `ERA_ADMIN_MIGRATION_DATABASE_URL`: distinct owner/migration role for that
     same Admin database.
   - `SCHOOL_ERP_DATABASE_URL`: dedicated read-only role for the ERP database.
   - `CLIENT_ORIGIN`: exactly `https://admin.eraphase.co.in`.
   - `SCHOOL_ERP_ADMIN_API_URL`: HTTPS URL of the already-published ERP private
     administrator API.
   - `SCHOOL_ERP_ADMIN_API_KEY`: same private service key configured on the
     published ERP backend.
   - `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and `EMAIL_FROM`: use a verified
     sender domain in Resend. Do not set SMTP credentials for this provider.
   - `JWT_SECRET` and `OTP_HASH_SECRET`: two independent random values, each
     at least 32 bytes.
3. Keep the two database URLs pointed at separate databases. Do not use the
   migration/owner URL as the runtime URL or use the ERP superuser for
   `SCHOOL_ERP_DATABASE_URL`.
4. Run `npm run db:migrate` with the migration credentials before starting the
   service, then run `npm run admin:bootstrap-owner -- admin@example.com
   FirstName LastName` once with the authorized owner's details. Render Free
   has no Shell access; run these one-time commands from a trusted local
   environment configured with the production migration credentials, or use a
   Render plan that supports pre-deploy commands.

Render Free blocks outbound SMTP ports 25, 465, and 587, so use the HTTPS
provider for OTP and invitation email on that plan. The API key must be stored
only in Render's environment settings. The configured `TRUST_PROXY=1` is for
Render's proxy. `COOKIE_SAME_SITE=none` is used because the default Render
hostname and the Vercel frontend are different sites. Browser policies may
block third-party cookies; for more reliable sign-in, attach a dedicated ERA
Admin API subdomain under `eraphase.co.in` in Render and use that HTTPS URL as
the frontend API URL. Do not reuse a hostname already serving the School ERP.

### Vercel frontend and domain

1. Create a Vercel project from this repository and set its **Root Directory**
   to `era-admin/frontend`. Use the Vite defaults (`npm run build`, output
   directory `dist`). The local `vercel.json` keeps browser-history routes
   working on refresh.
2. Set the build environment variable `VITE_API_BASE_URL` to the Render API's
   HTTPS base URL (or the dedicated Admin API subdomain if configured). This
   URL is public; do not put any API keys or database credentials in Vercel.
3. Add `admin.eraphase.co.in` to the Vercel project's Domains page. At the DNS
   provider for `eraphase.co.in`, add exactly the record Vercel displays and
   wait for domain verification and HTTPS to finish.
4. Confirm Render's `CLIENT_ORIGIN` remains exactly
   `https://admin.eraphase.co.in`, then redeploy the API and frontend after
   changing environment variables.

Never commit `.env` files or paste secrets into frontend settings.
