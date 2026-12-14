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


## UK domestic all-in fee check

For a £10.00 reward, the current UK domestic sandbox quote uses the conservative 2.8% + 20p premium-card ceiling:

- Raw calculated Stripe allowance: **53p**
- Developer-funded allowance, rounded up to 10p: **60p**
- All-in Playtested fee shown to the developer: **£1.60** (£1.00 retained amount + 60p allowance)
- Total checkout: **£11.60**
- If actual Stripe cost is 53p, 53p is reimbursed to the tester and the unused 7p is returned to the developer. Playtested retains **£1.00**.
- A standard UK card may cost about 37p at 1.5% + 20p, but the current domestic allowance deliberately uses the higher 2.8% + 20p ceiling because the card's exact pricing tier is not known before payment. In that case 37p is reimbursed and 23p of the 60p allowance is returned to the developer. Playtested still retains **£1.00**.

The customer sees one Playtested fee line in the modal and Stripe Checkout. The estimated processing/FX amount is shown as an included component, not as a second fee on top. The all-in fee increases as the reward and payment-cost estimate increase; the £1 retained amount is protected separately.

Public Stripe list prices are sandbox estimates only and remain disabled for live quote calculation. The connected account's actual Stripe BalanceTransaction and account-specific price agreement remain authoritative.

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

- Playtested targets at least £1.00 retained per successful tip, plus the separately defined euro-area adjustment where applicable.
- The developer sees one all-in Playtested fee: retained amount plus the processing/FX allowance. The included estimate is shown as a breakdown, not added twice.
- The allowance is rounded up to the next 10p so customer-facing fee amounts use 10p increments.
- Tester receives the full tip.
- Actual Stripe processing and FX evidence is captured from the connected-account BalanceTransaction, excluding the application fee from Stripe operating costs.
- Unused allowance, including the 10p rounding reserve, is returned to the developer after the paired refund legs are verified.
- If automatic reimbursement would reduce Playtested retention below £1.00, the transaction is held for manual review rather than partially reimbursed.
- Public Stripe list-price references are disabled and marked `SANDBOX_ONLY:`. Live checkout must fail closed unless the exact route has a dated, account-specific pricing confirmation.

## Release gate

Tipping remains paused. No production migration or live payment is authorised by this verification record. Before rollout, complete the new £1-fee/allowance payment cycle in GBP, resolve the US cross-currency refund mechanics, establish EEA and Canadian test accounts, and confirm account-specific pricing and cross-border eligibility with Stripe.
