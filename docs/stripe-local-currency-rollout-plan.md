# Standard tester-tip local-currency rollout plan

This branch completes the local-currency checkout and Stripe platform-settlement reconciliation implementation, stacked on PR #271 and PR #249. The final combined code and regression checks are being validated before production deployment. Production database changes, deployment, live pricing-rule activation and unpausing tips remain separate controlled release steps.

## Supported payout corridors

- United Kingdom: GBP
- United States: USD
- Canada: CAD
- Supported EEA payout countries: each country's Stripe-supported local settlement currency (EUR, CZK, DKK, HUF, CHF, NOK, PLN, RON or SEK).

The charge currency is selected from the tester's verified Stripe account country. Before checkout, the server must verify the connected account's actual default settlement currency and all external bank-account currencies. For automatic reconciliation, the charge currency and tester settlement currency must match. Unsupported, mixed-currency or unverified payout configurations remain blocked.

## Checkout pricing

- Use the verified processing allowance rule matching payout country, charge currency, settlement currency and card-origin group.
- Card-origin groups are domestic, EEA, UK and international. The issuing-country estimate is explicitly labelled and must not be confused with the tester's payout country.
- Calculate the progressive Playtested fee in the charge currency, with a local-currency minimum retained-margin floor derived from the ECB reference rate and a conservative buffer.
- The developer pays the tip, Playtested fee and disclosed processing allowance in the selected local currency.
- Store the exact charge currency, settlement currency, fee rule, FX quote and minimum retained GBP margin in the checkout snapshot and ledger.
- Checkout recovery must fail closed if the current Stripe settlement setup differs from the saved snapshot.

## Stripe reconciliation and refunds

For a successful direct charge, retrieve and verify:

1. The connected-account Charge and BalanceTransaction, including itemised processing, FX and unclassified fees.
2. The platform ApplicationFee and its platform BalanceTransaction.
3. Every successful ApplicationFee refund and its platform BalanceTransaction.
4. Every developer Charge refund and its status.

The intended refund sequence is to return the full processing allowance to the tester through the ApplicationFee, then refund the unused allowance to the developer through the original Charge. This leaves the tester with the full tip and Playtested with the platform fee.

Automatic reconciliation is permitted only when:
- all Stripe object IDs, amounts, currencies and metadata match the ledger;
- the tester's actual settlement currency matches the saved checkout snapshot;
- all required refund legs have succeeded and are idempotently recorded;
- platform settlement and refund BalanceTransactions are available and expressed in GBP;
- itemised fees are understood, with no unclassified or unexpected FX fee;
- the actual platform net after ApplicationFee refunds is at least £1.00.

If any condition fails, keep the payment in manual review. Never guess an exchange rate or mark a tester as reimbursed or a developer as refunded before Stripe confirms the relevant operation.

## Required test coverage

- GBP, USD, CAD, EUR and non-euro EEA currencies.
- Domestic, EEA, UK and international card-origin groups.
- Account default currency mismatch and mixed-currency external bank accounts.
- ECB stale, incomplete and unavailable rates.
- Checkout recovery after a settlement-currency change.
- Actual platform ApplicationFee BalanceTransaction and every refund BalanceTransaction.
- Idempotent webhook retries and partial/pending/failed refund legs.
- Minimum retained GBP margin at or above £1.00 after actual Stripe fees.
- Manual-review fallback for missing, inconsistent or unclassified evidence.

## Deployment boundary

The final branch contains the integrated implementation from PR #249 (Standard accounts), PR #271 (settlement-aware rules) and this local-currency work. Production migrations and deployment have not yet been applied. Keep tipping paused until the schema and application deployment are verified, the user's Standard account onboarding has been checked, and live account-specific processing and settlement pricing rules are configured with dated evidence. Do not require an additional live test payment solely to release the code. Existing Express mappings and historical tip records must remain unchanged.
