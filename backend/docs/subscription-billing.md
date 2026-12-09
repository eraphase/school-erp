# Subscription billing

## Billing behavior

- Moving to another academic session does not create or collect a payment. A move is allowed only when the school's subscription access rules permit it.
- Subscription renewals are separate from academic-session changes. New school signup payments create a paid yearly subscription, invoice, and payment record.
- Historical session memberships and their payment records are retained. Legacy schools are not automatically placed under subscription enforcement. The schema setup does not invent an expiry date or convert historical memberships into subscriptions; an owner must explicitly map legacy schools before enabling enforcement.
- Session-based membership controls are retired. Use ERA Admin's **Subscription & Billing** pages for subscriptions, invoices, and service access.

## Runtime and configuration

The ERP server runs the additive subscription schema setup after the school/tenant schema is ready. It then starts a recurring worker that applies scheduled service actions, transitions due subscriptions, issues configured renewal invoices, and processes renewal reminders.

Online payments use `ERA_ADMIN_RAZORPAY_KEY_ID` and `ERA_ADMIN_RAZORPAY_KEY_SECRET`. Configure the Razorpay webhook at `/api/razorpay/webhooks` and set its signing secret as `ERA_ADMIN_RAZORPAY_WEBHOOK_SECRET`. Keep all three credentials only in backend environments; never put them in the Admin frontend.

The Admin backend proxies private ERP billing endpoints using the configured ERP service connection. School users access their own billing portal through `/api/tenant-billing`.

## Invoice voiding and extensions

An authorized Admin can void an unpaid open invoice from the invoice list, with a recorded reason. Invoices with pending or captured payments cannot be voided; resolve those payment attempts first. Paid invoices are not voidable and require a credit-note workflow. Voiding an invoice does not change subscription dates or service state. A manual extension is blocked while an open invoice exists for the current renewal date; void that invoice first if an extension is appropriate.

Reminder delivery retries are at-least-once. A worker crash after a provider accepts an email but before the delivery is recorded can result in a duplicate message; the current email provider integration has no idempotency key.

## Deployment caution

Back up the ERP database and verify the configured connection before starting a deployment that includes the billing schema. No production migration or payment was run as part of this implementation. Validate the additive schema against a staging PostgreSQL database before rollout.

Tax calculation, add-on invoicing, refunds, and credit-note workflows still require implementation before those capabilities can be offered operationally.
