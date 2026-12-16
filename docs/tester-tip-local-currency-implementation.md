# Tester-tip local-currency implementation boundary

Status: private sandbox checkout now obtains a server-side ECB reference quote for the USD/CAD minimum-margin floor. Production quote, checkout, ledger and webhook remain GBP-only and local-currency refunds remain manual-review only.

## Supported currency mapping

- UK connected Merchant account: GBP
- US connected Merchant account: USD
- Canadian connected Merchant account: CAD
- Explicit euro-area connected Merchant accounts: EUR
- Other EEA/non-EEA payout countries: blocked until their settlement currency and Stripe corridor are explicitly verified.

The card issuing country is not used to choose the charge currency. It is a separate input to the card-processing pricing estimate. The connected Merchant account's country and verified settlement configuration determine the charge currency. Country is only a candidate mapping; the actual connected account configuration must be checked before a quote is offered.

## Monetary invariants

1. All persisted and calculated payment amounts must be integer minor units and must carry an explicit ISO currency code.
2. Never compare, add, subtract, refund, or reconcile amounts across currencies without an explicit verified conversion.
3. The minimum Playtested retained margin remains GBP 1.00. A non-GBP equivalent must be calculated using an approved, timestamped FX quote and rounded up to the next minor unit. If no verified FX quote is available, quote/checkout must fail closed.
4. The FX helper requires a quote object containing a positive rate, source identifier, and verification timestamp. This is metadata validation only, not authentication. The application must select and allowlist the trusted FX source; callers must not be allowed to assert an arbitrary source or rate.
5. All Checkout line items, application fees, payment intents, refunds and reconciliation legs for a given direct charge must use the same charge currency.
6. Stripe's actual balance transaction and application-fee objects remain authoritative. Test-mode fee amounts must not be used to set live pricing.
7. A currency conversion alone is not evidence of the fee charged for conversion. Itemized Stripe fee data and account-specific pricing confirmation are required.

## Required next integration work

- Add currency and minor-unit amount fields to the tester-tip ledger and all reconciliation legs, preserving legacy GBP records.
- Select and verify the connected Merchant account's settlement currency before quoting.
- Use the same currency in all three Checkout line items and the application fee.
- Refactor quote, checkout recovery, webhook fee calculation, tester reimbursement, developer allowance return, refunds, disputes, and admin history to carry currency explicitly.
- Prevent automatic reconciliation if Stripe reports mismatched currencies, an unverified FX rate, unknown fee types, or insufficient refund capacity.
- Add tests for domestic GBP/EUR/USD/CAD flows and cross-border controls, including idempotent retries and partial refunds.
- Keep the production tipping pause in force until a complete end-to-end sandbox regression suite passes and live Stripe pricing is independently confirmed.

## Why this foundation is not yet enabled

The existing webhook currently treats GBP as an invariant and deliberately sends cross-currency fee/reimbursement legs to manual review. Replacing only the checkout currency would create unsafe mixed-currency accounting. The helper and tests establish the supported-currency boundary and minimum-margin conversion rule without weakening those existing safeguards. USD/CAD webhook processing remains manual review even when the quote succeeds.
