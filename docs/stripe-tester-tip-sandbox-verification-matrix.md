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

The Playtested service margin scales with the tip amount. Stripe processing and FX estimates are added on top, then shown as one all-in Playtested fee. The UK domestic sandbox allowance uses the conservative 2.8% + 20p premium-card ceiling and is rounded up to the next 10p.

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

For the £10 example, a 53p actual fee returns 7p of the 60p allowance to the developer. If the actual standard UK rate applies (about 37p on the example amount), 23p is returned. The actual Stripe BalanceTransaction remains authoritative.

The customer sees one Playtested fee line in the modal and Stripe Checkout. The estimated processing/FX amount is shown as an included component, not charged a second time. The service margin increases with the tip amount, while the processing allowance separately covers estimated payment costs.

Public Stripe list prices are sandbox estimates only and remain disabled for live quote calculation. The connected account's actual Stripe BalanceTransaction and account-specific price agreement remain authoritative.

## Country and card-origin coverage

| Connected-account country | Account in Development database | Actual completed charge | Remaining work |
|---|---|---|---|
| UK | Active | One UK account / US-issued card charge | Repeat using a UK-issued card and the scaled-margin schedule |
| EEA | No account recorded. France-only sandbox allowance rows are configured; other EEA payout countries remain unconfigured. | None | Create a France sandbox tester account, complete onboarding and test the EEA payout route. Add country-specific pricing before enabling other EEA payout countries. |
| USA | Active | One US account / US-issued card charge. The older £1.50-fee / no-allowance attempt is still held for manual review because charge currency GBP differs from settlement currency USD. | Resolve cross-currency reimbursement before another US-payout test. The sandbox webhook deliberately holds all cross-currency fee refunds for manual review. |
| Canada | No account recorded. Domestic and international sandbox allowance rows are configured. | None | Create a Canadian sandbox tester account, complete onboarding and test domestic/international card corridors. |

The card issuing country is not the tester's payout-account country. The Stripe-reported Charge card country is the payment evidence; the checkout selector is an estimate for choosing a test card. The Development database currently has nine pricing rows, all marked `SANDBOX_ONLY:` and disabled for live checkout. There are zero live-enabled processing rules.

## Current preview and safety status

- Integrated sandbox branch commit `105ef046` is deployed to the dedicated `playtested-preview` Render service.
- GitHub Actions run 1298 passed the tipping regression suite, TypeScript and production build for that commit.
- The customer card-origin selector offers only UK, EEA / Europe, USA and Canada; the payout selector uses actual supported Stripe account countries grouped into those regions.
- The Playtested production service and live tipping state were not changed by this preview deployment.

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

## Release gate

Tipping remains paused. No production migration or live payment is authorised by this verification record. Before rollout, complete the scaled-margin/allowance payment cycle in GBP, resolve the US cross-currency refund mechanics, establish EEA and Canadian test accounts, and confirm account-specific pricing and cross-border eligibility with Stripe.
