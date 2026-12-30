# Anna's Farm — multi-supplier pilot

## Run locally on Windows
Install Node.js 22+ (24 LTS recommended). Extract the zip and run START-WEBSITE.cmd. It installs dependencies when necessary. Keep the terminal open. Open http://localhost:3001/ . Data is saved in local-data; back up this folder while the server is stopped.

## Demo only
- Platform owner: http://localhost:3001/owner.html — owner@annasfarm.com / owner123
- Supplier demo: http://localhost:3001/?role=admin&farm=AF001 — admin@annasfarm.com / admin123
- Register a second supplier using Supplier Admin > Create an account. Save the generated code.
- Sign into the platform owner page and approve the supplier for 30 days.
- Log in as the new supplier and add vegetables. Share the vendor invitation link from the supplier sidebar or owner dashboard.
- Vendors choose the exact farm name or code, or open the invitation link. A vendor can use the same mobile and password to request access to another farm. Each farm approves its own vendor membership. Farmers can use their existing login on another active supplier.
- Orders, stock, listings, reports, ledgers and invoices are scoped to each farm. Carts are separated by farm.
- Owner can approve, renew or suspend suppliers manually. Vegetable order payments are handled by suppliers, not the platform owner. No payment gateway or SMS OTP has been connected.

## Verification
Run npm test for the original application workflow plus second-supplier isolation, vendor membership, farmer scope, and subscription approval/suspension/renewal.

## Before real-world launch
This is a local MVP, not an audited production service. Demo passwords are public. Set strong JWT_SECRET, ADMIN_PASSWORD and SUPER_ADMIN_PASSWORD before creating the databases for real deployment, set NODE_ENV=production, configure HTTPS and persistent storage, implement password recovery and mobile verification, access and request rate limits, audit logs, backups and monitoring, and complete privacy/security review. The per-supplier SQLite design is suitable for initial pilot testing; scale and concurrency need validation. Use a fresh deployment database or a reviewed migration rather than copying unreviewed test data. Real OTP and online subscription billing need external services. Invite links are for supplier selection, not authentication.
