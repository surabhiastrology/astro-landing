# Checkout recovery — Preview and Production

Last reviewed: 26 December 2026. Recovery is live as of this review; external configuration may change. Read the current deployment and scheduler state before operating it.

Checkout recovery records explicit WhatsApp consent only when a submitted checkout creates a Razorpay order. It does not capture half-filled forms. Before each reminder it checks Razorpay and paid orders, checks STOP opt-outs, and makes at most one template-send attempt per claimed record. A phone with a recent accepted reminder is suppressed for seven days. Preview waits at least two minutes; Production defaults to ten minutes. Set `CHECKOUT_RECOVERY_DELAY_MINUTES` in Vercel Production to an integer from 1 to 1439 to change the delay for new checkouts, then redeploy. Invalid or missing values fall back to ten minutes. Existing records retain their original due time. The scheduler interval and execution delays add to the waiting time. The code defaults to disabled without the Production switches; at review time the switches were enabled.

Pending reminders expire 24 hours after consent. Each run marks expired pending records as expired without sending, and rechecks the window immediately before a send. This applies to Preview and Production; the `expired` runner count reports expired records, not delivered messages. The runner atomically claims pending records and does not automatically retry an ambiguous failed API attempt. These controls reduce duplicates, but do not describe the entire external payment and message system as exactly-once.

## Current production operation

- The external **cron-job.org** job named **Surabhi Cart Recovery** calls the Production `/api/checkout-recovery/run` endpoint using POST and an `Authorization: Bearer` header. It was enabled at review time on a ten-minute schedule, with failure notifications configured. Confirm its actual state, headers and alerts in the dashboard. Never place the secret in the URL, documentation, screenshots or logs.
- `vercel.json` schedules `/api/cron/followup`, a different flow; it does not schedule recovery. A manual runner invocation or a cron-job.org test run processes real eligible customers, not just test data.
- Production requires `CHECKOUT_RECOVERY_PRODUCTION_ENABLED`, `NEXT_PUBLIC_CHECKOUT_RECOVERY_PRODUCTION`, and `CHECKOUT_RECOVERY_WEBHOOK_ENABLED` set to `true`, the correct app secret, runner secret, live sender credentials, approved template, and `CHECKOUT_RECOVERY_MESSAGING_ACCOUNT_ID`. That account must contain the approved live recovery template. The runner fails closed when the account ID is missing or invalid. Verify values in the service dashboard; do not commit them.
- `POST /api/checkout-recovery/run` returns aggregate `checked`, `sent`, `skipped`, `failed`, and `expired`. Here `sent` means Meta accepted the request; signed WhatsApp webhooks later update `messageStatus` to `delivered`, `read`, or `failed`. A 200 response from the job only means the batch request succeeded, not that all messages reached recipients.
- The first Production launch expired 135 stale pending records without sending. One later customer attempt was accepted but received delivery failure `131049`; a controlled live test on 26 December was delivered and the tester confirmed receipt. These are historical results, not a guarantee of future delivery. Monitor current delivery statuses, failures and Meta billing.

## Flow and safeguards

1. A customer submits the checkout with the WhatsApp consent checkbox selected. `app/api/create-order/route.ts` creates the Razorpay order and a `checkout_recoveries` record with the consent text and `dueAt`. Payment still works if optional recovery recording fails.
2. The runner selects only due, unexpired Production records, claims each record, and checks STOP, the seven-day suppression window, Razorpay payment status and locally saved paid orders before sending. Eligibility is rechecked near the send. The runner processes at most 20 candidates per run.
3. The approved template's URL button passes a recovery token to `/api/checkout-recovery/continue`. The route validates the token, notes the click, and redirects to checkout with service and plan. **Personal checkout details are not prefilled.** Do not log or share recovery links or tokens.
4. A new paid order can be attributed to recovery when the clicked token and phone match. Both payment-completion paths save `recoveredFromCart`; admin email includes `[CART RECOVERY]`. The recovery record can store the recovered order and amount. Preview orders also use `[TEST ORDER]`.
5. The signed WhatsApp webhook records message statuses and STOP opt-outs in the appropriate environment. Do not replace the global live callback to test Preview; use the test-account callback override. Keep webhook validation and STOP handling operational even when pausing sends.

For a production-safe check, use a fresh opted-in unpaid checkout on an authorized test number, keep the live scheduler's effect on other due records in mind, and inspect only the intended record and aggregate status. Do not reset customer records or resend ambiguous failures. If a number has a recent reminder or has opted out, a fresh test may be skipped.

## Preview configuration

Set these variables in Vercel's **Preview environment** (not Production), then redeploy Preview:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_CHECKOUT_RECOVERY_PREVIEW` | Set to `true` to display the optional checkbox on Preview. |
| `CHECKOUT_RECOVERY_RUN_SECRET` | A new random secret for the protected run and metrics endpoints. |
| `CHECKOUT_RECOVERY_TEST_PHONES` | Comma-separated E.164 digits of verified test recipients, for example `919999999999`. No plus signs. Required fail-closed allowlist. |
| `CHECKOUT_RECOVERY_TEST_TEMPLATE` | Approved test-WABA template name, for example `checkout_reminder_test_en`. |

The existing `WHATSAPP_TEST_PHONE_ID`, `WHATSAPP_TEST_TOKEN`, and Razorpay test keys remain unchanged. Do not paste any token or secret into source control or chat.

## Meta test template

Create and approve a **Marketing** template in the **test WhatsApp Business Account**, language **English** (`en`). Suggested body:

> Radhe Radhe 🙏 You started an order with Surabhi Astrology. If you would still like to complete it, use the button below. If you already paid, please ignore this message. Reply STOP to stop reminders.

Add one URL button labelled **Continue checkout**. Its URL must be:

`https://test.surabhiastrology.com/api/checkout-recovery/continue?token={{1}}`

Supply a harmless sample token when Meta asks for a variable example. The code supplies the actual random token when sending. If Meta changes the template category or rejects the wording, follow its review result and update the configuration; do not send a free-form substitute.

## Running the Preview test

Vercel's existing cron is for the production follow-up flow; it does **not** run this route. Preview has no recovery schedule documented at this review. After two minutes from an opted-in test checkout, invoke `POST https://test.surabhiastrology.com/api/checkout-recovery/run` with header `Authorization: Bearer <CHECKOUT_RECOVERY_RUN_SECRET>`. If Vercel Authentication protects the site, the caller also needs an authorized deployment-protection bypass header. Do not put bypass values in the public URL or WhatsApp message. Check the domain's actual deployment before testing.

Read `GET https://test.surabhiastrology.com/api/checkout-recovery/metrics` with the same Authorization header for aggregate counts. This reports truly paid orders recovered through the reminder link. It does not fabricate message cost: compare delivered count with actual Meta WhatsApp Manager billing for the test WABA. Test-number messages may have no charge during Meta's trial.

Test cases: no checkbox → no record; checked and unpaid → one reminder; paid before run → none; repeated run → no duplicate; STOP before run → none; STOP after send → future proactive follow-ups suppressed; reminder click followed by captured test payment → one recovered paid order. Use only allowlisted verified test recipients.

## Production configuration and release checklist

Use this checklist when setting up a new environment or changing the existing live configuration. Production was already enabled at the review date; do not reset its switches or callback just to follow the checklist.

1. Create and approve a separate Marketing reminder template in the **live WABA**, English (`en`), with one dynamic URL button. The live button URL must be `https://kundalireport.surabhiastrology.com/api/checkout-recovery/continue?token={{1}}`. Keep the paid-order disclaimer and STOP instruction in the approved body. The test template and test sender cannot be used for live customers.
2. Review the exact checkout consent wording and privacy notice with the business owner. Consent is unchecked by default and stored with its text and timestamp. Do not use half-filled form data to send messages.
3. Set these variables in the **Production environment only**: `CHECKOUT_RECOVERY_LIVE_TEMPLATE` (approved live template name), `CHECKOUT_RECOVERY_MESSAGING_ACCOUNT_ID` (account owning that template), `CHECKOUT_RECOVERY_RUN_SECRET` (a separate random Production secret), and `WHATSAPP_APP_SECRET` (the Meta app secret used to verify live webhooks). `CHECKOUT_RECOVERY_DELAY_MINUTES` controls the delay for new records. Keep `WHATSAPP_PHONE_ID` and `WHATSAPP_TOKEN` for the live sender; do not replace them with test credentials. For a new setup, keep the switches below unset or `false` until each launch step.
4. Confirm the existing live Meta webhook still points to `/api/whatsapp/webhook` on `kundalireport.surabhiastrology.com` and delivers a valid `x-hub-signature-256` header. Set `CHECKOUT_RECOVERY_WEBHOOK_ENABLED=true` in Production and redeploy **before enabling sends**. This turns on signature validation for all live webhook traffic, so verify the live chat flow immediately. Leave this switch and `WHATSAPP_APP_SECRET` configured if new recovery sends are later disabled: signed STOP messages and delivery statuses must still be processed.
5. Verify the existing cron-job.org scheduler calls `POST https://kundalireport.surabhiastrology.com/api/checkout-recovery/run` with `Authorization: Bearer <Production CHECKOUT_RECOVERY_RUN_SECRET>` every ten minutes. The route is not in `vercel.json`. A successful HTTP 200 only means the batch completed; inspect `checked/sent/skipped/failed` and delivery webhooks.
6. After deployment, signed-webhook verification, and configuration, set `CHECKOUT_RECOVERY_PRODUCTION_ENABLED=true` and `NEXT_PUBLIC_CHECKOUT_RECOVERY_PRODUCTION=true` in Production and redeploy. The first enables server-side recording/sending; the second displays the consent checkbox. Both plus the webhook switch must be true for the Production runner to send. Keep Preview variables scoped to Preview.
7. Verify an unpaid opt-in order, a paid-before-run order, the live return link, a captured recovered payment with admin-email label, STOP, and actual delivered/read statuses. Read aggregate Production metrics using the authenticated `/api/checkout-recovery/metrics` endpoint. Reconcile real message cost in WhatsApp Manager. Disable the two Production send/UI flags and redeploy to stop new recovery collection and sends if needed; retain the webhook switch and app secret so prior links, STOP, and delivery callbacks still work. Existing live chatbot/payment flows must be checked after any such change.

Never copy a test token, test phone ID, or Preview webhook bypass into Production. Never paste access tokens, webhook URLs containing bypass values, or recovery return tokens into chat or tickets.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Due records stay pending | Scheduler enabled and recent history; correct Production endpoint, POST method and Authorization header; Production deployment and switches. Do not run a live batch casually. |
| `meta_404_code_132001` | Verify the approved template name, English language and the messaging account containing it. Confirm the live sender and `CHECKOUT_RECOVERY_MESSAGING_ACCOUNT_ID` refer to the intended setup. |
| `meta_401_code_190` | Check sender token validity and permissions without exposing the token. |
| `meta_delivery_code_131049` | Meta accepted the request but reported a delivery failure. Review the specific delivery status and Meta's current guidance; do not count it as delivered or blindly resend. |
| Checkout opens without personal details | Current intended behavior: service and plan are restored, but personal fields are not prefilled. |
| Reminder is late | Compare `dueAt`, the ten-minute scheduler interval, execution history and backlog. The delay is a minimum, not a delivery guarantee. |
