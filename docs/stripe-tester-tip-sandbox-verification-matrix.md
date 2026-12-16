# Tester tip sandbox verification matrix

**Updated:** 16 December 2026  
**Environment:** Playtested Development Supabase project and Stripe test mode  
**Purpose:** Separate completed Stripe test transactions, quote-only corridor checks, automated regression coverage and outstanding live-release gates.

## Current pricing design

The developer-funded fee is made up of two distinct components:

1. The Playtested service fee, which is retained by Playtested.
2. A conservative Stripe processing and currency-conversion allowance, estimated from the connected tester account's country, settlement currency and the developer's selected card-origin region.

The allowance is calculated against the full Checkout amount, including the allowance itself, and rounded **up** to the next 10p. It is never rounded down. The actual Stripe fee is confirmed from the connected-account BalanceTransaction after a payment. Any unused allowance is returned to the developer through the paired reconciliation refunds. The allowance is not Playtested profit.

The current progressive service-fee schedule is:

| Tester tip | Playtested service fee |
|---:|---:|
| £3 to £5 | £0.80 |
| £10 | £0.90 |
| £15 | £1.20 |
| £20 | £1.50 |
| £25 | £1.80 |
| £30 | £2.10 |

The minimum Playtested fee retained after an automatic processing-cost overrun is 80p. A transaction that would breach that floor is held for manual review rather than partially reimbursed.

## £10 quote-only corridor matrix

Use a £10 tip for the first pass so the combinations can be compared like-for-like. The figures below are the current **sandbox estimates based on public Stripe list prices**, with the allowance rounded up to 10p. They are not account-specific live quotes and do not authorise live pricing.

| Tester payout account | Card issuing region | Raw cost estimate (approx.) | Displayed allowance | Playtested service fee | Total Playtested fee | Developer total |
|---|---|---:|---:|---:|---:|---:|
| UK | UK | 52p | 60p | 90p | £1.50 | £11.50 |
| UK | EEA / Europe | 49p | 50p | 90p | £1.40 | £11.40 |
| UK | USA | 73p | 80p | 90p | £1.70 | £11.70 |
| UK | Canada | 73p | 80p | 90p | £1.70 | £11.70 |
| France (EEA) | EEA / Europe | 87p | 90p | 90p | £1.80 | £11.80 |
| France (EEA) | UK | 83p | 90p | 90p | £1.80 | £11.80 |
| France (EEA) | USA | 91p | £1.00 | 90p | £1.90 | £11.90 |
| France (EEA) | Canada | 91p | £1.00 | 90p | £1.90 | £11.90 |
| USA | USA | 76p | 80p | 90p | £1.70 | £11.70 |
| USA | UK | 94p | £1.00 | 90p | £1.90 | £11.90 |
| USA | EEA / Europe | 94p | £1.00 | 90p | £1.90 | £11.90 |
| USA | Canada | 94p | £1.00 | 90p | £1.90 | £11.90 |
| Canada | Canada | 83p | 90p | 90p | £1.80 | £11.80 |
| Canada | UK | 93p | £1.00 | 90p | £1.90 | £11.90 |
| Canada | EEA / Europe | 93p | £1.00 | 90p | £1.90 | £11.90 |
| Canada | USA | 93p | £1.00 | 90p | £1.90 | £11.90 |

The quote must display these components as separate rows: **Tester receives**, **Estimated Stripe processing and conversion costs (rounded up to 10p)**, **Playtested service fee**, and **Total Playtested fee**, followed by **Total you pay**. Stripe-hosted Checkout still uses a single combined Playtested-fee line item, so the allowance is not charged twice.

The figures are derived from published public prices and the configured conservative fixed-cost estimates. They are useful for checking that the correct country/card pricing band is selected and that the displayed allowance is rounded correctly. They are not evidence of the connected accounts' negotiated live prices. Stripe test-mode BalanceTransaction fees validate the integration and reconciliation data shape, not live processing prices.

## How to run the first manual test pass

This pass is quote-only. Do not click through to a payment.

1. Open the private preview as the designated Tip Tester / developer test identity and open an accepted feedback item marked Useful.
2. Open **Send a tip**.
3. Set **Tester's Stripe payout account country** to the account being tested. This represents the tester's connected Stripe account.
4. Set **Country or region where your payment card was issued** separately. This is only the card-origin estimate used before Checkout.
5. Select £10 and press **Calculate total**. Record the four fee components and total shown.
6. Repeat across the 16 combinations in the table. Then spot-check £5 and £15 for UK/UK and one international combination to confirm the margin and allowance scale correctly.

The card-origin selector must contain only UK, EEA / Europe, USA and Canada. The tester payout selector contains actual Stripe-supported account countries grouped under those four regions. France represents EEA card origin in the UI; the actual card country is captured from Stripe after payment and must not be inferred from the estimate selector.

If the account settles in a currency other than GBP, the quote may be displayed for comparison, but the private sandbox checkout remains blocked until cross-currency Stripe fee reconciliation and the paired refund legs are verified. **Do not attempt a France, USA or Canada cross-currency payment during this quote-only pass.** Non-EUR EEA payout settlement routes are blocked from quoting until the local fixed card fee has been separately priced.

## Actual Stripe test-mode transactions recorded

| Tester connected-account country | Actual card issuing country | Charge / settlement currency | Tip | Actual Stripe operating fees | Reconciliation outcome | Status |
|---|---|---|---:|---:|---|---|
| United Kingdom (GB) | United States (US) | GBP / GBP | £10.00 | £0.56 processing | £0.56 application-fee refund credited to connected account; recorded tester net £10.00 | Completed |
| United States (US) | United States (US) | GBP / USD | £10.00 | $0.73 processing + $0.15 currency conversion = $0.88; £0.69 equivalent at Stripe's recorded exchange rate | No automatic refund. Cross-currency reconciliation held for manual review. | Review required |

These transactions pre-date the current 80p-to-£2.10 margin schedule and the 10p-rounded developer-funded allowance. They prove that the connected-account charge and the UK/US BalanceTransaction evidence paths have worked in test mode. They do **not** prove that the new margin/allowance model has completed its end-to-end acceptance cycle.

## Country and card-origin coverage

| Connected-account country | Account in Development database | Actual completed charge under current allowance model | Remaining work |
|---|---|---|---|
| UK | Active | None yet under the revised 10p-rounded allowance model | Complete a UK/UK same-currency sandbox payment and verify tester reimbursement plus unused-allowance return. |
| EEA | France sandbox account created and account-readiness checks passed. EUR-settling France rules exist as sandbox-only estimates. Non-EUR EEA settlement routes are blocked pending fixed-fee pricing. | None yet under the revised allowance model | Quote-only matrix first. A French GBP-to-EUR payment and both refund legs remain blocked pending verification. |
| USA | US sandbox account created and account-readiness checks passed. | An older GBP/USD payment remains held for manual review. | Do not start another USD-settled payment until the cross-currency reimbursement/refund workflow is verified. |
| Canada | Canadian sandbox account created and account-readiness checks passed. CAD sandbox estimate rules exist. | None yet under the revised allowance model | Quote-only matrix first. A CAD-settled payment and both refund legs remain blocked pending verification. |

The card issuing country is not the tester's payout-account country. Stripe's actual Charge card country is the payment evidence; the checkout selector is only an estimate for selecting a test-card scenario.

## Automated verification versus Stripe transaction evidence

The regression suite covers:
- processing/FX allowance gross-up against the full Checkout amount;
- 10p upward rounding across UK, EEA, US and Canada estimate bands;
- the 80p minimum retained Playtested margin and progressive margin schedule;
- account settlement-currency detection and non-EUR EEA route blocking;
- application-fee reimbursement, unused-allowance return and shortfall handling;
- Stripe fee parsing that excludes the application fee from Stripe operating costs;
- webhook replay/idempotency, refund/dispute ledger records and manual-review safeguards;
- isolation of sandbox-only public-price references from live quote calculation.

These are code-level regression checks. They are not additional Stripe transactions, live pricing evidence or proof of live account eligibility.

## Preview, Development and production status

- PR #256 remains a draft integration PR. CI run [49689399827](https://github.com/rumplesplintshins-commits/playtested/actions/runs/49689399827) passed for commit `8a986116ab03b3a2a0e8e12e2a24fee43e62d0d6`, including all tester-tip regressions, TypeScript and the production build.
- The dedicated Render preview service `playtested-preview` is live on commit `8a986116ab03b3a2a0e8e12e2a24fee43e62d0d6` (deployment `dep-dcgu99c9v7es73ee1k40`). The Next.js process reported ready after deployment.
- Both Development migrations were successfully applied on 16 December 2026: the 80p-to-£2.10 progressive margin schedule and the non-EUR EEA quote-block migration.
- The Development fee RPC was checked directly: £3 = 80p; £5 = 80p; £10 = 90p; £15 = £1.20; £20 = £1.50; £25 = £1.80; £30 = £2.10.
- The Development database has zero live-enabled processing rules. Twenty-four non-EUR EEA card-origin pricing rows are marked as unpriced and blocked. France's EUR sandbox estimate rows, plus the UK, US and Canadian sandbox estimate rows, remain disabled from live pricing.
- Development contains active, onboarded sandbox payout accounts for GB, FR, US and CA. Their country records do not prove live platform pricing or cross-currency refund eligibility.
- The Playtested production service, production database and live tipping pause have not been changed by this work.

## Connect pricing model and cost boundaries

New connected Merchant accounts request:
- `fees_collector = stripe`
- `losses_collector = stripe`
- `dashboard = full`
- direct charges on the connected account.

Quote, checkout and readiness endpoints re-read and validate these account settings. This is the Stripe-managed account configuration, but it is not by itself proof that Playtested's **live platform-level Connect pricing model** is set to **Stripe handles pricing**. That platform setting still needs separate verification or written Stripe Support confirmation before release.

Stripe's published UK Connect pricing lists no platform account, payout-volume or per-payout fees under Stripe handles pricing. The £2 monthly active-account fee and 0.25% + 10p per payout are listed under You handle pricing. This does not eliminate card processing, currency conversion, dispute costs or any applicable cross-border fee. Stripe must confirm the live platform pricing model, country eligibility, account-specific processing prices and any cross-border fee that applies to Playtested's exact direct-charge flow before launch. See [Stripe Connect pricing](https://stripe.com/gb/connect/pricing).

## Production release gates

1. Latest CI passes and the corrected build is deployed to the private preview.
2. Complete the 16 quote-only combinations above and verify the displayed estimates, margin and totals.
3. Complete one UK/UK same-currency sandbox payment using the new margin/allowance model. Verify the actual BalanceTransaction fee, tester receives the full tip, and any unused allowance is returned correctly.
4. Keep France, USA and Canada cross-currency sandbox checkout blocked until the complete application-fee refund, tester reimbursement and developer unused-allowance refund flow is proven for each settlement currency.
5. Obtain Stripe confirmation of the live platform-level Stripe handles pricing model, exact country/card rates, cross-border eligibility and any applicable Connect fees.
6. Define and test full/partial refund and dispute responsibilities.
7. Only then review production migration, legacy tester payout-account migration and controlled live rollout.

Tipping remains paused. No production migration or live payment is authorised by this verification record.
