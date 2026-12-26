# Surabhi Astrology — Kundali website

This Next.js application serves the Kundali landing page, common service checkout, payment confirmation page, WhatsApp bot webhook, and shared orders/admin dashboard.

**New developer?** Start with [the developer handover guide](docs/DEVELOPER_HANDOVER.md), then read the [checkout recovery guide](docs/checkout-recovery-preview.md) before changing the WhatsApp reminder flow. Do not put credential values in this repository.

## Local development

1. Run `npm ci`.
2. Obtain development-only credentials from the project owner and keep them in an untracked `.env.local` file. See the handover guide for variable names. Do not use Production payment or WhatsApp credentials locally.
3. Run `npm run dev` (default: `http://localhost:3000`). For port 3100, run `npm run dev -- -p 3100`.
4. Run `npx tsc --noEmit` and `npm run build` before proposing a deployment.

Preview and Production are separate releases. Check the branch and deployment currently assigned to the test domain before testing: `preview` and `master` have diverged. See the handover before changing payment, Meta tracking, webhook, or order code.
