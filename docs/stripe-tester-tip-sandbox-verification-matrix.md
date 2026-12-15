# Tester tip sandbox verification matrix

**Evidence checked:** 15 December 2026  
**Environment:** Playtested Development Supabase project and Stripe test mode  
**Purpose:** Keep completed Stripe transactions distinct from automated regression coverage and outstanding country/currency work.

## Actual Stripe test-mode transactions recorded

| Tester connected-account country | Actual card issuing country | Charge / settlement currency | Tip | Actual Stripe operating fees | Reconciliation outcome | Status |
|---|---|---|---:|---:|---|---|
| United Kingdom (GB) | United States (US) | GBP / GBP | £10.00 | £0.56 processing | £0.56 application-fee refund credited to connected account; recorded tester net £10.00 | Completed |
| United States (US) | United States (US) | GBP / USD | £10.00 | $0.73 processing + $0.15 currency conversion = $0.88; £0.69 equivalent at Stripe's recorded exchange rate | No automatic refund. Cross-currency reconciliation held for manual review. | Review required |

These two transactions pre-date the flat £1 platform-fee rollout and were charged with a £1.50 application fee and no developer-funded processing allowance. They prove that the connected-account charge and the UK/US BalanceTransaction evidence paths have worked in test mode. They do **not** prove the scaled-margin and processing-allowance arrangement is complete.


## UK domestic scaled-margin check

The Playtested service margin scales with the tip amount. Stripe processing and FX estimates are added on top, then shown as one all-in Playtested fee. The fee table below is the UK-issued, premium-UK-card ceiling (2.8% + 20p), rounded up to the next 10p. Other card regions have separate allowance rules. For example, the £15 UK-payout / US-issued-card quote uses an 80p allowance, making the checkout total £16.85 (£15 tip + £1.05 service fee + 80p estimated Stripe cost).

The card-region selector is limited to four options: UK, EEA / Europe, United States and Canada. The UK estimate deliberately uses the 2.8% + 20p premium-card ceiling because the payer's card type is not known before payment. Standard UK cards are 1.5% + 20p; EEA cards are 2.5% + 20p. This explains why the conservative UK ceiling can be higher than the EEA estimate even though a standard UK card is cheaper. Any unused allowance is returned after Stripe confirms the actual fee.

The customer-facing EEA / Europe option uses France as an internal two-letter representative value only, to preserve the existing two-character estimate ledger field. It is displayed as EEA / Europe, and Stripe's actual two-letter card country is recorded after payment. Tester payout-account choices remain actual Stripe account countries, grouped under UK, EEA / Europe, United States and Canada; only EEA member countries are included.

| Tip | Playtested margin | Estimated Stripe allowance | All-in Playtested fee | Total checkout |
|---:|---:|---:|---:|---:|
| £3.00 | £0.90 | £0.40 | £1.30 | £4.30 |
| £5.00 | £0.90 | £0.40 | £1.30 | £6.30 |
| £10.00 | £1.00 | £0.60 | £1.60 | £11.60 |
| £15.00 | £1.05 | £0.70 | £1.75 | £16.75 |
| £20.00 | £1.10 | £0.90 | £2.00 | £22.00 |
| £25.00 | £1.15 | £1.00 | £2.15 | £27.15 |
| £30.00 | £1.20 | £1.20 | £2.40 | £32.40 |

For a UK-issued premium-card £10 example, a 53p actual fee returns 7p of the 60p allowance to the developer. The recorded UK connected-account / US-issued-card transaction cost 56p, so the same 60p allowance would return 4p. If a standard UK card is actually charged (about 37p on the same amount), 23p is returned. The actual Stripe BalanceTransaction remains authoritative.

The customer sees one Playtested fee line in the modal and Stripe Checkout. The estimated processing/FX amount is shown as an included component, not charged a second time. The service margin increases with the tip amount, while the processing allowance separately covers estimated payment costs.

Public Stripe list prices are sandbox estimates only and remain disabled for live quote calculation. The connected account's actual Stripe BalanceTransaction and account-specific price agreement remain authoritative.

## Country and card-origin coverage

| Connected-account country | Account in Development database | Actual completed charge | Remaining work |
|---|---|---|---|
| UK | Active | One UK account / US-issued card charge | Repeat using a UK-issued card and the scaled-margin schedule |
| EEA | No EEA account recorded yet. Disabled sandbox-only pricing rows now cover 29 supported EEA / Europe payout-account countries, each keyed to its local settlement currency and three separate card-origin bands. | None | Create a France or other EEA sandbox tester account, complete onboarding and test EEA-card, UK-card and US/Canada-card corridors. Add account-specific evidence before enabling any EEA rule for live checkout. |
| USA | Active | One US account / US-issued card charge. The older £1.50-fee / no-allowance attempt is still held for manual review because charge currency GBP differs from settlement currency USD. | Resolve cross-currency reimbursement before another US-payout test. The sandbox webhook deliberately holds all cross-currency fee refunds for manual review. |
| Canada | No account recorded. Domestic and international sandbox allowance rows are configured. | None | Create a Canadian sandbox tester account, complete onboarding and test domestic/international card corridors. |

The card issuing country is not the tester's payout-account country. The Stripe-reported Charge card country is the payment evidence; the checkout selector is an estimate for choosing a test card. The Development database currently has 94 pricing rows across 32 payout countries, including 29 EEA / Europe countries. All 94 are marked `SANDBOX_ONLY:` and disabled for live checkout. There are zero live-enabled processing rules.

## Current preview and safety status

- Integrated sandbox application commit `486e8480` is deployed and live on the dedicated `playtested-preview` Render service at `https://playtested-preview.onrender.com`.
- GitHub Actions run 1373 passed all tipping regressions, settlement-currency checks, unclassified-fee audit and admin reporting, TypeScript and production build for the deployed PR head.
- The customer card-origin selector offers only UK, EEA / Europe, USA and Canada; the payout selector uses actual supported Stripe account countries grouped into those regions.
- The fee quote retrieves the tester account's Stripe `default_currency` and external bank accounts. The rule lookup is keyed by payout country, GBP charge currency, actual account settlement currency and card-origin band. An additional GBP settlement bank account on a non-GBP-primary account is blocked until the separate multi-currency settlement fee is priced.
- The Playtested production service and live tipping state were not changed by this preview deployment.
- The production `tester_tip_fee_rules` table still contains the earlier £1.50/progressive schedule. The new 90p–£1.20 service-margin schedule exists only in Development and must be applied through the reviewed production migration after the dependent PRs are merged. Production tipping is paused, so the old schedule cannot be used for live tips.

## Automated verification versus Stripe transaction evidence

The CI suite contains isolated tests for:
- processing/FX allowance gross-up and fee parsing;
- application-fee reimbursement and unused-allowance return calculations;
- the 90p minimum margin and the step-up to £1.20 at the maximum tip;
- cross-currency manual-review behaviour;
- webhook event replay/idempotency;
- refund/dispute ledger records and ordering;
- UK, EEA, US and Canadian fee-estimate calculations;
- sandbox-only pricing isolation from live quote calculation.

These tests are code-level regression evidence. They are not additional Stripe transactions and must not be described as completed country onboarding or live pricing verification.

## Commercial target and safeguards

- the service margin scales from 90p at low tip amounts to £1.20 at the maximum tip; country-specific processing and FX costs are covered by the allowance rather than a separate fixed euro-area surcharge.
- The developer sees one all-in Playtested fee: the scaled service margin plus the processing/FX allowance. The included estimate is shown as a breakdown, not added twice.
- The allowance is rounded up to the next 10p so customer-facing fee amounts use 10p increments.
- Tester receives the full tip.
- Actual Stripe processing and FX evidence is captured from the connected-account BalanceTransaction, excluding the application fee from Stripe operating costs.
- Unused allowance, including the 10p rounding reserve, is returned to the developer after the paired refund legs are verified.
- If automatic reimbursement would reduce the margin below 90p, the transaction is held for manual review rather than partially reimbursed.
- Public Stripe list-price references are disabled and marked `SANDBOX_ONLY:`. Live checkout must fail closed unless the exact route has a dated, account-specific pricing confirmation.

## Connect pricing model and cost boundaries

- New connected Merchant accounts request `fees_collector = stripe`, `losses_collector = stripe` and `dashboard = full`. Quote and checkout re-read these settings and reject an account that does not match. This is the Stripe-handles-pricing configuration, not the old platform-priced Express setup.
- Stripe's published UK Connect pricing lists no platform account, payout-volume or per-payout fees when Stripe handles connected-account pricing. The £2 monthly active-account fee and 0.25% + 10p per payout are listed under the platform-handles-pricing model. Stripe separately lists cross-border payout pricing from 0.25% for cross-border payout flows. Playtested uses direct charges on the connected account rather than platform transfers; Stripe must confirm the account's live country eligibility and whether any Connect cross-border charge applies to that exact funds flow before launch. See [Stripe Connect pricing](https://stripe.com/gb/connect/pricing) and [direct charge documentation](https://docs.stripe.com/connect/charges).
- For direct charges, Stripe's FX guidance says a conversion occurs when charge currency differs from the connected account settlement currency and no matching additional settlement bank account is enabled. Stripe's public FX monetisation guidance describes a 2% additional application-fee allowance for direct charges with currency conversion. The code estimates this conservatively and captures Stripe's actual BalanceTransaction fee after payment. See [Stripe FX monetisation guidance](https://support.stripe.com/questions/monetizing-currency-conversion-%28fx%29-fees?locale=en-GB).
- Stripe's October 2026 multi-currency-settlement guidance says the fee is incurred when funds settle in a non-primary currency (not when a payout is created); when the connected account pays its own Stripe fees, it is deducted from that connected account's balance. If a non-GBP-primary tester account has a GBP settlement bank account, a GBP charge may settle in that secondary currency and trigger this separate MCS fee rather than ordinary FX. Stripe's published UK MCS rate is 1% of volume; its October 2026 update removed the previous minimum fee. The MCS item is reported in the Stripe All Fees Report as `multi_currency_settlement`, so it must not be assumed to appear in the charge's BalanceTransaction `fee_details`. The quote checks connected-account external bank accounts and fails closed if the charge currency is enabled for secondary settlement. If an MCS-described line is nevertheless surfaced in fee details, the webhook records it as unclassified and holds reconciliation for manual review. The All Fees Report must also be reviewed against the sandbox evidence before live rollout. See [Stripe MCS fee guidance](https://support.stripe.com/questions/understand-your-multi-currency-settlement-fees). Unclassified/MCS fee components are separately stored in each ledger as both original settlement-currency minor units and a conservatively converted GBP amount. They are included in actual total Stripe cost and margin/shortfall calculations, while the manual-review guard prevents an unpriced component from triggering automatic refunds.
- Stripe's published Connect pricing is not a guarantee of Playtested's negotiated account-level rate or country approval. No claim of “zero Stripe fees” is made: connected accounts still incur card processing, currency conversion where applicable, and any country-specific payout or dispute costs.

## Production migration order

1. Merge and deploy PR #249 (Stripe Standard / Stripe-managed account foundation) to `v11`.
2. Merge and deploy PR #256 (private sandbox, updated margin and settlement-currency-aware fee rules) on top of that foundation.
3. Apply the reviewed production migrations for the new fee schedule and settlement-currency rule schema. Do not copy any `SANDBOX_ONLY:` rows into production.
4. Keep the tipping pause enabled until actual Stripe fee/refund evidence, country eligibility and account-specific rates have been signed off.

## Release gate

Tipping remains paused. No production migration or live payment is authorised by this verification record. Before rollout, complete the scaled-margin/allowance payment cycle in GBP, resolve the US cross-currency refund mechanics, establish EEA and Canadian test accounts, and confirm account-specific pricing and cross-border eligibility with Stripe.
