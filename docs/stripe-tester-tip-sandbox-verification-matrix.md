# Tester tip sandbox verification matrix

**Evidence checked:** 14 December 2026  
**Environment:** Playtested Development Supabase project and Stripe test mode  
**Purpose:** Keep completed Stripe transactions distinct from automated regression coverage and outstanding country/currency work.

## Actual Stripe test-mode transactions recorded

| Tester connected-account country | Actual card issuing country | Charge / settlement currency | Tip | Actual Stripe operating fees | Reconciliation outcome | Status |
|---|---|---|---:|---:|---|---|
| United Kingdom (GB) | United States (US) | GBP / GBP | £10.00 | £0.56 processing | £0.56 application-fee refund credited to connected account; recorded tester net £10.00 | Completed |
| United States (US) | United States (US) | GBP / USD | £10.00 | $0.73 processing + $0.15 currency conversion = $0.88; £0.69 equivalent at Stripe's recorded exchange rate | No automatic refund. Cross-currency reconciliation held for manual review. | Review required |

These two transactions pre-date the flat £1 platform-fee rollout and were charged with a £1.50 application fee and no developer-funded processing allowance. They prove that the connected-account charge and the UK/US BalanceTransaction evidence paths have worked in test mode. They do **not** prove the new £1 plus processing-allowance arrangement is complete.


## UK domestic quote check

For a £10.00 reward and £1.00 Playtested fee, the current private UK domestic sandbox estimate uses a deliberately conservative 2.8% + 20p ceiling:

- Processing allowance: **53p**
- Checkout total: **£11.53**
- If Stripe's actual standard UK card rate applies (1.5% + 20p), the corresponding fee estimate is **37p** and the 16p excess should be returned to the developer after actual fee reconciliation.
- Premium UK cards are publicly listed at 2.8% + 20p. The 53p estimate is therefore a ceiling for this test scenario, not a claim that every UK card is charged at the premium rate.

Source: Stripe UK public pricing, https://stripe.com/gb/pricing. Public pricing is a sandbox comparison only and remains disabled for live quote calculation. The connected account's actual Stripe BalanceTransaction and account-specific price agreement remain authoritative.

## Country and card-origin coverage

| Connected-account country | Account in Development database | Actual completed charge | Remaining work |
|---|---|---|---|
| UK | Active | One UK account / US-issued card charge | Repeat using a UK-issued card and the new flat £1 fee |
| EEA | No account recorded | None | Create a supported EEA test account, complete onboarding and test domestic/UK card corridors |
| USA | Active | One US account / US-issued card charge | Resolve cross-currency reimbursement and repeat with the new fee/allowance |
| Canada | No account recorded | None | Create Canadian test account, complete onboarding and test domestic/international card corridors |

The card issuing country is not the tester's payout-account country. The Stripe-reported Charge card country is the payment evidence; the checkout selector is an estimate for choosing a test card.

## Automated verification versus Stripe transaction evidence

The CI suite contains isolated tests for:
- processing/FX allowance gross-up and fee parsing;
- application-fee reimbursement and unused-allowance return calculations;
- the £1 retained-platform-fee floor;
- cross-currency manual-review behaviour;
- webhook event replay/idempotency;
- refund/dispute ledger records and ordering;
- UK, EEA, US and Canadian fee-estimate calculations;
- sandbox-only pricing isolation from live quote calculation.

These tests are code-level regression evidence. They are not additional Stripe transactions and must not be described as completed country onboarding or live pricing verification.

## Commercial target and safeguards

- Retained Playtested platform fee: £1.00 per successful tip, plus the separately defined euro-area country adjustment where applicable.
- Tester receives the full tip.
- Developer-funded processing and FX allowance is itemised separately.
- Actual Stripe processing and FX evidence is captured from the connected-account BalanceTransaction, excluding the application fee from Stripe operating costs.
- Unused allowance is returned to the developer after the paired refund legs are verified.
- If automatic reimbursement would reduce Playtested retention below £1.00, the transaction is held for manual review rather than partially reimbursed.
- Public Stripe list-price references are disabled and marked `SANDBOX_ONLY:`. Live checkout must fail closed unless the exact route has a dated, account-specific pricing confirmation.

## Release gate

Tipping remains paused. No production migration or live payment is authorised by this verification record. Before rollout, complete the new £1-fee/allowance payment cycle in GBP, resolve the US cross-currency refund mechanics, establish EEA and Canadian test accounts, and confirm account-specific pricing and cross-border eligibility with Stripe.
