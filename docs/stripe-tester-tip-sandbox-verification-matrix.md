# Tester tip sandbox verification matrix

**Updated:** 16 December 2026  
**Environment:** Playtested Development Supabase project and Stripe test mode  
**Purpose:** Separate completed Stripe test transactions, quote-only corridor checks, automated regression coverage and outstanding live-release gates.

## Current pricing design

The developer pays three separate amounts:

1. The tester tip, which is the amount the tester must ultimately receive.
2. One Playtested fee, retained by Playtested after the tester's Stripe costs are reimbursed.
3. A separate estimated Stripe processing and currency-conversion cost, calculated from the tester's connected-account country, settlement currency and selected card-origin region.

There is no separate safety-allowance line. The existing Playtested fee amount is preserved as one fee. The Stripe estimate is shown and charged separately, without rounding up to a 10p safety buffer. After payment, Stripe's actual BalanceTransaction fee is used to reimburse the tester so they receive the full tip. Any unused estimate is returned to the developer; if actual costs exceed the estimate, Playtested covers the shortfall subject to the existing minimum-retained-margin safeguard.

The current progressive base service-fee schedule is used to calculate the Playtested fee, alongside the existing fee configuration for the selected route. For a £10 tip, the existing configured Playtested fees vary by payout/card corridor as shown below.

| Tester tip | Playtested service fee |
|---:|---:|
| £3 to £5 | £1.00 |
| £10 | £1.10 |
| £15 | £1.40 |
| £20 | £1.70 |
| £25 | £2.00 |
| £30 | £2.30 |

The minimum Playtested margin retained after processing costs is £1.00. A transaction that would breach that floor is held for manual review rather than partially reimbursed.

## £10 quote-only corridor matrix

Use a £10 tip for the first pass so the combinations can be compared like-for-like. The figures below are **private-sandbox estimate outputs** using the disabled SANDBOX_ONLY rate rows. They are based on public Stripe list prices and conservative fixed-cost assumptions (30p for EUR/USD and 25p for CAD settlement routes). The estimator now grosses up exactly for the percentage fee charged on the Stripe-estimate line itself; it does not add a discretionary buffer or round the estimate to 10p. They are not account-specific negotiated quotes or actual transaction fees and do not authorise live pricing.

| Tester payout account | Card issuing region | Estimated Stripe cost | Playtested fee | Developer total |
|---|---|---:|---:|---:|
| UK | UK | 55p | £1.70 | £12.25 |
| UK | EEA / Europe | 51p | £1.60 | £12.11 |
| UK | USA | 59p | £1.70 | £12.29 |
| UK | Canada | 59p | £1.70 | £12.29 |
| France (EEA) | EEA / Europe | 93p | £2.00 | £12.93 |
| France (EEA) | UK | 89p | £2.00 | £12.89 |
| France (EEA) | USA | 99p | £2.10 | £13.09 |
| France (EEA) | Canada | 99p | £2.10 | £13.09 |
| USA | USA | 80p | £1.90 | £12.70 |
| USA | UK | 102p | £2.10 | £13.12 |
| USA | EEA / Europe | 102p | £2.10 | £13.12 |
| USA | Canada | 102p | £2.10 | £13.12 |
| Canada | Canada | 89p | £2.00 | £12.89 |
| Canada | UK | 101p | £2.10 | £13.11 |
| Canada | EEA / Europe | 101p | £2.10 | £13.11 |
| Canada | USA | 101p | £2.10 | £13.11 |

The quote and Stripe-hosted Checkout must display separate lines for **Tester receives**, **Estimated Stripe costs**, and **Playtested fee**, followed by **Total you pay**. The application fee sent to Stripe equals the Playtested fee plus the separately collected Stripe estimate.

The figures are derived from published public prices and the configured conservative fixed-cost estimates. They are useful for checking that the correct country/card pricing band is selected and that the displayed Stripe estimate covers the percentage charge on the full Checkout amount. They are not evidence of the connected accounts' negotiated live prices. Stripe test-mode BalanceTransaction fees validate the integration and reconciliation data shape, not live processing prices.

## How to run the first manual test pass

This pass is quote-only. Do not click through to a payment.

1. Open the private preview as the designated Tip Tester / developer test identity and open an accepted feedback item marked Useful.
2. Open **Send a tip**.
3. Set **Tester's Stripe payout account country** to the account being tested. This represents the tester's connected Stripe account.
4. Set **Country or region where your payment card was issued** separately. This is only the card-origin estimate used before Checkout.
5. Select £10 and press **Calculate total**. Record the tester tip, one Playtested fee, separate Stripe estimate and total shown.
6. Repeat across the 16 combinations in the table. Then spot-check £5 and £15 for UK/UK and one international combination to confirm the margin and allowance scale correctly.

The card-origin selector must contain only UK, EEA / Europe, USA and Canada. The tester payout selector contains actual Stripe-supported account countries grouped under those four regions. France represents EEA card origin in the UI; the actual card country is captured from Stripe after payment and must not be inferred from the estimate selector.

If the account settles in a currency other than GBP, the quote may be displayed for comparison, but the private sandbox checkout remains blocked until cross-currency Stripe fee reconciliation and the paired refund legs are verified. **Do not attempt a France, USA or Canada cross-currency payment during this quote-only pass.** Non-EUR EEA payout settlement routes are blocked from quoting until the local fixed card fee has been separately priced.

## Actual Stripe test-mode transactions recorded

| Tester connected-account country | Actual card issuing country | Charge / settlement currency | Tip | Actual Stripe operating fees | Reconciliation outcome | Status |
|---|---|---|---:|---:|---|---|
| United Kingdom (GB) | United States (US) | GBP / GBP | £5.00 | 40p processing | The £37p estimate was below the 40p actual fee; automatic reimbursement was correctly held to protect the £1.00 retained-margin floor. Tester reimbursement remains outstanding for manual resolution. | Review required |
| United States (US) | United States (US) | GBP / USD | £10.00 | $0.73 processing + $0.15 currency conversion = $0.88; £0.69 equivalent at Stripe's recorded exchange rate | No automatic refund. Cross-currency reconciliation held for manual review. | Review required |

These transactions pre-date the current £1.00-to-£2.30 margin schedule and the 10p-rounded developer-funded allowance. They prove that the connected-account charge and the UK/US BalanceTransaction evidence paths have worked in test mode. They do **not** prove that the new margin/allowance model has completed its end-to-end acceptance cycle.

## Country and card-origin coverage

| Connected-account country | Account in Development database | Actual completed charge under current allowance model | Remaining work |
|---|---|---|---|
| UK | Active | A £5 payment completed with a US-issued test card, not a UK-issued card. Actual fee exceeded the estimate by 3p and reimbursement was held safely. | Resolve the held test record, then complete a UK-issued card test using the corrected grossed-up estimate. |
| EEA | France sandbox account created and account-readiness checks passed. EUR-settling France rules exist as sandbox-only estimates. Non-EUR EEA settlement routes are blocked pending fixed-fee pricing. | None yet under the revised allowance model | Quote-only matrix first. A French GBP-to-EUR payment and both refund legs remain blocked pending verification. |
| USA | US sandbox account created and account-readiness checks passed. | An older GBP/USD payment remains held for manual review. | Do not start another USD-settled payment until the cross-currency reimbursement/refund workflow is verified. |
| Canada | Canadian sandbox account created and account-readiness checks passed. CAD sandbox estimate rules exist. | None yet under the revised allowance model | Quote-only matrix first. A CAD-settled payment and both refund legs remain blocked pending verification. |

The card issuing country is not the tester's payout-account country. Stripe's actual Charge card country is the payment evidence; the checkout selector is only an estimate for selecting a test-card scenario.

## Automated verification versus Stripe transaction evidence

The regression suite covers:
- separate Stripe cost estimates across UK, EEA, US and Canada processing/FX bands;
- one Playtested fee plus one separate Stripe cost in the developer total;
- the £1.00 minimum retained Playtested margin and progressive margin schedule;
- account settlement-currency detection and non-EUR EEA route blocking;
- application-fee reimbursement, unused-allowance return and shortfall handling;
- Stripe fee parsing that excludes the application fee from Stripe operating costs;
- webhook replay/idempotency, refund/dispute ledger records and manual-review safeguards;
- isolation of sandbox-only public-price references from live quote calculation.

These are code-level regression checks. They are not additional Stripe transactions, live pricing evidence or proof of live account eligibility.

## Preview, Development and production status

- PR #256 remains a draft integration PR. The latest preview commit is `8a986116ab03b3a2a0e8e12e2a24fee43e62d0d6` (`Update mocked BalanceTransaction total for the revised application fee`).
- GitHub Actions passed on both the push and pull-request runs for that commit. The run included all tester-tip regression suites, the 10p allowance-rounding tests, TypeScript and the production build.
- The dedicated Render `playtested-preview` service is on `feature/private-tip-sandbox`; the latest deploy is live. Production is a separate service and has not been deployed by this work.
- The Development Supabase project has the £1.00-to-£2.30 margin schedule active and the non-EUR EEA quote-block migration. The active database fee schedule was read back and confirmed as £1.00 through £5, 2% of the portion from £5 to £10, then 6% above £10.
- Development has zero enabled live processing-pricing rules. Its public-price rows are explicitly sandbox-only; non-EUR EEA rows are marked unpriced and blocked. Production database migrations and live tipping remain untouched.
- The latest preview build and Development migrations are ready for the quote-only manual matrix. No additional payment is required to check the 16 displayed estimates.

## Connect pricing model and cost boundaries

New connected Merchant accounts request:
- `fees_collector = stripe`
- `losses_collector = stripe`
- `dashboard = full`
- direct charges on the connected account.

Quote, checkout and readiness endpoints re-read and validate these account settings. This is the Stripe-managed account configuration, but it is not by itself proof that Playtested's **live platform-level Connect pricing model** is set to **Stripe handles pricing**. That platform setting still needs separate verification or written Stripe Support confirmation before release.

Stripe's published UK Connect pricing lists no platform account, payout-volume or per-payout fees under Stripe handles pricing. The £2 monthly active-account fee and 0.25% + 10p per payout are listed under You handle pricing. This does not eliminate card processing, currency conversion, dispute costs or any applicable cross-border fee. Stripe must confirm the live platform pricing model, country eligibility, account-specific processing prices and any cross-border fee that applies to Playtested's exact direct-charge flow before launch. See [Stripe Connect pricing](https://stripe.com/gb/connect/pricing).

## Production release gates

1. [x] Latest CI passes and the corrected build is deployed to the private preview.
2. [ ] Complete the 16 quote-only combinations above and verify the displayed estimates, margin and totals.
3. [ ] Complete one UK/UK same-currency sandbox payment using the new margin/allowance model. Verify the actual BalanceTransaction fee, tester receives the full tip, and any unused allowance is returned correctly.
4. [ ] Keep France, USA and Canada cross-currency sandbox checkout blocked until the complete application-fee refund, tester reimbursement and developer unused-allowance refund flow is proven for each settlement currency.
5. [ ] Obtain Stripe confirmation of the live platform-level Stripe handles pricing model, exact country/card rates, cross-border eligibility and any applicable Connect fees.
6. [ ] Define and test full/partial refund and dispute responsibilities.
7. [ ] Only then review production migration, legacy tester payout-account migration and controlled live rollout.

Tipping remains paused. No production migration or live payment is authorised by this verification record.
