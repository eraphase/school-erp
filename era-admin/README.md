# Era Phase company portal

This is the company-facing registration and subscription workspace, separate from the school ERP frontend.

## Run locally

1. Start the existing ERP backend from `backend` (`npm run dev`) and make sure its PostgreSQL database is available.
2. For local development, set `ERA_ADMIN_DEMO_LOGIN=true` in `backend/.env` while `NODE_ENV=development`. The demo account (`admin` / `admin123`) is created only when no company admin exists. Do not enable this in production.
3. For production, leave demo login disabled and set `ERA_ADMIN_SETUP_KEY` in `backend/.env` to a unique random value of at least 32 characters. Generate one with:

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

4. Optionally copy `.env.example` to `.env` and set `VITE_ERP_LOGIN_URL` to the URL of the existing ERP login page.
5. Install this portal's dependencies and start it:

   ```sh
   npm install
   npm run dev
   ```

6. With demo login enabled, sign in at `/admin/login` using `admin` / `admin123`. For production first-time setup, open `/admin/setup` and use the configured one-time setup key.

The backend creates the company-admin, module-pricing and school-registration tables on startup. The setup key is only accepted before the first company admin exists.

## Current scope

The company workspace includes registration, school overview charts, a searchable school desk, a read-only school detail page, manual school registry assignment, invoice and payment UI, school-consent support requests, dynamic module management, an offers desk, and a Desktop Desk for centrally registered Windows installations. Desktop Desk reads and updates installation licence records through the authenticated ERP API; it does not connect the browser directly to PostgreSQL. Company administrators manually set expiry dates and enable or disable access. Dates selected there expire at 11:59 PM India Standard Time. A desktop that is offline cannot receive an immediate remote switch-off; it observes the change at its next successful licensing check and remains governed by its locally saved expiry in the meantime.

Assignments require a school code, administrator username, contact details, city, state, and address. The initial module catalog is Default, Examination, Student Attendance, Faculty/Employee Attendance, Employee Desk with role management, Faculty Desk with subject management, Stock Management, Hostel Management, and Library Management. You can add modules by selecting pages currently present in the school admin sidebar; later sidebar pages appear in the selector. Detail pages open in a separate tab and do not provide ERP access.

Company billing uses only the separate `ERA_ADMIN_RAZORPAY_KEY_ID` and `ERA_ADMIN_RAZORPAY_KEY_SECRET` backend settings. Do not reuse the existing `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`, which are for school fee collection. The UI creates invoices and requires a backend-generated Razorpay order and server-side payment verification; only captured, verified payments count as paid. Paid and outstanding totals come from the billing ledger, while recurring subscription value remains labeled as an estimate. Without the Era-admin Razorpay credentials, invoice creation works but checkout returns a configuration error.

The backend creates the company-admin, module-pricing, school-registry, billing-ledger, and support-consent tables at startup. Company billing and school assignment APIs are documented in [`../backend/ERA_ADMIN_API.md`](../backend/ERA_ADMIN_API.md). Support requests expire if not approved; approval is limited to the assigned school admin and records consent only. It does not expose school data or start an impersonation session.

Offers can discount one module or the total plan by percentage and have a start/end window. The offers desk lists recorded acceptances, but schools cannot complete purchases yet.

**Database architecture:** all schools share one PostgreSQL database and schema. A school code resolves to its registry `school_id`; authenticated requests set that tenant context, and PostgreSQL row-level security enforces it on tenant-owned tables. Startup safely backfills legacy rows only when their school can be identified unambiguously. There is no per-school database provisioning.

The school Modules Store shows assigned and available catalog modules and current offers, but checkout is disabled, and page selections are not yet used to enforce route/API access. School detail pages open separately and remain read-only; support consent does not create an impersonation or remote-control session.

For a deployed portal, set `ERA_ADMIN_ORIGIN` on the backend to the exact portal origin and configure `VITE_ERP_LOGIN_URL` to the deployed school ERP login page before building the frontend.
