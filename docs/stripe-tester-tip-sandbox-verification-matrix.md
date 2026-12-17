# Tester tip sandbox verification matrix

**Updated:** 17 December 2026  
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

The Development database was inspected again on 16 December after the latest US and CAD tests. The actual Charge card country is used below; the card-country selector is only an estimate and can differ.

| Tester connected-account country | Selected card estimate | Actual Stripe card country | Charge / connected settlement | Tip / application fee / total | Actual connected processing fee | Platform application-fee settlement evidence | Current interpretation |
|---|---|---|---|---|---:|---|---|
| UK | US | US | GBP / GBP | £10.00 / £1.50 + £0.59 allowance / £12.09 | 58p | Not captured in this older event snapshot | Tester reimbursement of 59p and unused developer allowance return of 1p completed in the earlier GBP reconciliation. |
| USA | US | US | USD / USD | US$10.00 / US$1.80 + US$0.67 allowance / US$12.47 | US$0.66 | Not captured in this older event snapshot | Earlier code reimbursed the tester US$0.67 and returned US$0.01 unused allowance. This is not sufficient release evidence because the platform-side application-fee settlement and its costs were not captured. The current webhook deliberately holds USD/CAD for manual review until that audit is complete. |
| Canada | CA | **US** | CAD / CAD | CA$10.00 / CA$2.25 + CA$0.68 allowance / CA$12.93 | CA$0.78 | Platform application fee: £1.59 gross, 3p Stripe conversion fee, £1.56 net; recorded exchange rate 0.541639 | Held for manual review. No tester reimbursement or developer allowance refund was issued. The actual card was US-issued, so this does not prove a Canada-issued card corridor. |

The Canadian payment proves that the CAD-denominated ApplicationFee settled into Playtested's GBP platform balance: £1.59 gross, 3p fee and £1.56 net. It does **not** yet prove the refund economics. A private, fixed-record test-mode audit endpoint is now available to reimburse the recorded CA$0.78 processing fee and capture the resulting platform GBP BalanceTransaction plus any separate FX-fee entries. The audit has not yet been triggered, so the ledger remains in manual review.

The older US domestic record did complete the connected-account reimbursement and unused-allowance return, but it predates the platform-side settlement audit. It must not be treated as proof that the complete platform margin is verified. The current sandbox code holds both USD and CAD routes for manual review until the original application-fee credit and the tester reimbursement/refund balance transactions can be reconciled in GBP.

These records pre-date the current final integration and are sandbox evidence only. They do not establish live Stripe processing prices or authorize production pricing rules.

## Country and card-origin coverage

| Connected-account country | Development evidence | Remaining work |
|---|---|---|
| UK | GBP-settled tips have completed with UK, EEA, US and Canadian-issued test cards. The connected-account fee reimbursement and unused-allowance return have passed for the recorded GBP examples. | Retain the GBP regression coverage and verify current platform-side balance transaction evidence before release. |
| EEA | France sandbox account created and readiness checks passed. EUR quote estimates exist, but no EUR payment has completed through the current reconciliation flow. | Complete EUR domestic and cross-border tests, including platform-side settlement and both refund legs. Non-EUR EEA settlement routes remain blocked until separately priced. |
| USA | US sandbox account created. A US-issued card completed a USD domestic charge and an earlier tester reimbursement/allowance return. Platform-side settlement evidence was not captured for that older run. | Re-run or replay under the current audit code to capture the platform application-fee BalanceTransaction and verify the tester reimbursement's GBP balance effect before enabling automatic USD reconciliation. |
| Canada | Canadian sandbox account created. A CAD charge completed, but Stripe reported the actual card country as US rather than Canada. Platform-side application-fee settlement evidence was captured in GBP. | Use a Canada-issued test card to prove the domestic card-origin band, then verify the application-fee refund's actual GBP balance effect and any developer allowance return. |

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

- PR #257 remains a draft integration PR and is not mergeable onto the Standard integration branch. Its latest documentation-only commit is `267fc98ff5f07fdfc40b6e15032eea94a54330c2`; the dedicated Render `playtested-preview` service deployed that commit successfully and remains on `feature/private-tip-sandbox`.
- GitHub Actions run `49912754413` passed on the updated preview branch, including the tester-tip regression suite, TypeScript and production build.
- The Development Supabase project now has the two latest sandbox audit migrations: `20261216214924_tester_tip_sandbox_fx_quote_audit` and `20261216214928_tester_tip_sandbox_platform_settlement_audit`. The repository migration filenames now use those same applied versions, so these two audit migrations match Development's recorded history. Older preview migrations still need a full drift review before this branch can be promoted. These were applied to Development only; no production migration was applied.
- Added Development audit migrations `20261217081729` and `20261217081929` (both the idempotent platform ApplicationFee refund audit fields) and `20261217082921` (connected-account BalanceTransaction audit fields). The repository filenames now match these exact Development migration versions; all were applied to Development only.
- The private sandbox audit endpoint is now fixed-record USD/CAD: CAD performs only the recorded tester ApplicationFee refund in test mode; USD is read-only and verifies the already-completed tester and developer refunds. For USD it also validates the connected charge fee itemisation and connected refund BalanceTransaction, then confirms connected net after refunds equals the full US$10.00 tester reward. The control is restricted to the designated developer, signed-in preview session, and sandbox key.
- The existing Canadian sandbox payment's platform-side settlement evidence was backfilled from its stored, signed-webhook fee snapshot into the new Development ledger columns: GBP 159p gross, 3p fee, 156p net, exchange rate 0.541639. The row remains `manual_review`; no tester reimbursement or developer allowance refund was issued.
- The same CAD record confirms the selected card estimate was CA, but Stripe reported the actual card country as US. It is not evidence of a Canadian-issued card.
- Development still has zero enabled live processing-pricing rules. Public-price rows remain sandbox-only, non-EUR EEA rows remain unpriced and blocked, and production migrations and live tipping remain untouched.
- The CAD platform-side tester-refund BalanceTransaction is still missing because the explicit test-mode CAD audit has not yet been triggered. The USD platform-side original ApplicationFee and refund BalanceTransactions can be audited read-only; the connected charge/refund leg checks are now in code. Automatic CAD remains in `manual_review` until a genuine Canada-issued card and wider corridor checks are complete.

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
4. [ ] Trigger the fixed-record CAD test-mode application-fee refund audit, verify the actual GBP debit and any FX fees leave at least £1.00 net, then repeat with a fresh US domestic sandbox payment under the same audit.
5. [ ] Keep France and all cross-currency sandbox checkout blocked until the complete application-fee refund, tester reimbursement and developer unused-allowance refund flow is proven for each settlement currency.
6. [ ] Obtain Stripe confirmation of the live platform-level Stripe handles pricing model, exact country/card rates, cross-border eligibility and any applicable Connect fees.
7. [ ] Define and test full/partial refund and dispute responsibilities.
8. [ ] Only then review production migration, legacy tester payout-account migration and controlled live rollout.

Tipping remains paused. No production migration or live payment is authorised by this verification record.
