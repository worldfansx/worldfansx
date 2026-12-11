# WORLDFANSX — Starter MVP

**Conecta. Disfruta. Apoya.**

This ZIP contains a starter project, not a finished production platform. It includes a responsive landing page, Express API skeleton, PostgreSQL schema, and basic registration/login endpoints.

## Requirements
- Node.js 20+
- PostgreSQL 14+
- npm

## Run locally
1. Extract the ZIP.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and set your database URL and a strong random `JWT_SECRET`.
4. Create a PostgreSQL database named `worldfansx`.
5. Run the SQL in `database/schema.sql` against that database.
6. Run `npm run dev` (or `npm start`).
7. Open `http://localhost:3000`.

## Included
- Public landing page and responsive styling.
- Express server with Helmet and basic API rate-limit placeholder guidance.
- Health endpoint.
- User registration and login with bcrypt password hashing and JWT.
- PostgreSQL schema for users, creator profiles, subscriptions, posts, transactions, payouts, and reports.

## Important before accepting real payments or adult content
This is a development scaffold. Do not launch with real users, sensitive uploads, or real money until you have:
- A payment provider's written approval for your exact business model, including adult content if offered, recurring billing, creator payouts, refunds, and chargebacks.
- Legal advice for Dominican Republic operations and every country you serve.
- Robust age/identity verification, consent and performer documentation, moderation, takedown and complaint workflows.
- Secure private media storage, signed access URLs, malware scanning, backups, monitoring, audit logs, and security testing.
- A production-grade payout ledger and reconciliation process. Never treat a browser balance as authoritative.
- A proper cookie/session strategy, CSRF protections where applicable, rate limiting, email verification, password reset, MFA for administrators, and account recovery.
- A review of taxes, privacy, data retention, consumer protection, and content policies.

The sample API intentionally does not implement payments, uploads, messaging, creator payouts, or admin operations. Those require provider-specific and security-sensitive design.

## Environment
See `.env.example`. Never commit `.env` or secrets to GitHub.

## Suggested next milestones
1. Email verification and password recovery.
2. Creator onboarding and identity/age verification integration.
3. Creator profile and public discovery.
4. Private media delivery and moderation.
5. Payment-provider selection and sandbox integration.
6. Subscription lifecycle and immutable financial ledger.
7. Creator dashboard and audited payout workflow.
8. Admin console, reporting, and operational controls.
