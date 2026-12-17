# International tester-tip pricing decision record

**Research snapshot:** 14 December 2026  
**Status:** Reference only. No fee rules are seeded or enabled from this document.

## Scope and architecture

Playtested intends to use Stripe-managed pricing with separate full-dashboard Stripe Merchant connected accounts for testers in the UK, Stripe-supported EEA countries, the USA and Canada. New transactions are intended to be direct charges on the tester's connected Merchant account.

The account configuration requests Stripe to collect payment fees and cover connected-account losses. Under direct charges, processing fees are charged to the connected account, while Playtested receives its application fee. The developer-funded processing allowance/reimbursement is a separate application-level mechanism and must be verified against the actual account balance transaction before production rules are enabled.

The pricing below is Stripe's publicly advertised standard online card pricing for businesses/accounts in the named country. It is a research baseline, **not confirmation of the exact negotiated or connected-account price for Playtested's Stripe platform**. Account-specific pricing and supported corridors must be confirmed in the Stripe Dashboard or with a Connect specialist.

## Published online card pricing baselines

| Connected account country | Card origin | Published processing price |
|---|---|---|
| UK | Standard UK card | 1.5% + £0.20 |
| UK | EEA card | 2.5% + £0.20 |
| UK | Other international card | 3.15% + £0.20 |
| EEA | Standard EEA card | 1.5% + €0.25 |
| EEA | UK card | 2.5% + €0.25 |
| EEA | Other international card | 3.15% + €0.25 |
| USA | Domestic card | 2.9% + US$0.30 |
| USA | International card | Additional 1.5% |
| Canada | Domestic card | 2.9% + C$0.30 |
| Canada | International card | Additional 0.8% |

Published conversion add-ons:
- UK and EEA pricing pages list an additional 2% where currency conversion is required.
- US pricing lists an additional 1% where currency conversion is required.
- Canada's current online card pricing page lists an additional 2% where currency conversion is required (corrected from the earlier 1% research note).

Card origin and currency conversion are separate variables. The tester's connected-account country selects the local pricing schedule; the developer's card origin selects the card-origin band; the charge and settlement currencies determine whether conversion applies.

## Live eligibility gate (17 December 2026)

The final release branch now includes the local-currency Checkout, ledger, webhook, refund and platform-settlement reconciliation implementation for GBP, USD, CAD and supported EEA payout currencies. It verifies the connected Merchant account's country, default settlement currency and bank-account currencies before quoting or taking payment. Automatic reconciliation is allowed only where the charge and settlement currencies match and Stripe returns all required evidence. Mixed-currency, unsupported or incomplete configurations fail closed to manual review.

Production is still on the pre-release `v11` deployment and has not received these migrations or application changes yet. Its processing-allowance table currently has no rules enabled. This is intentional: the new code will not start a payment until there is an enabled, dated, evidence-backed rule matching the exact payout country, charge currency, settlement currency and card-origin group. Public list prices and sandbox-mode fees are not treated as proof of the live account's negotiated rates.

For the first live onboarding verification, use the user's UK tester account and confirm GBP as the primary settlement currency. Card-origin estimates for UK, EEA, US and Canadian cards remain separate from the tester's payout country. Do not unpause tips until the production rules for the routes being opened have been populated from live account-specific pricing evidence.

## Multi-currency settlement update (16 December 2026)

Stripe's current Connect guidance says a multi-currency settlement fee is charged when funds settle into an account balance in a currency other than that account's primary currency. Since October 2026, the fee is recorded when the eligible payment settles, rather than when the payout is created. A payment settling in the connected account's primary currency does not incur this multi-currency settlement fee. The fee follows the account where the funds settle.

This is distinct from a currency-conversion fee: a payment converted into the account's primary currency incurs the FX fee instead of the multi-currency settlement fee. The current Stripe guidance does not by itself establish whether the application-fee movement from a connected Merchant account to Playtested incurs a separate cross-border or currency-conversion cost in this exact direct-charge configuration. Obtain Stripe's written confirmation and inspect the platform-side balance transactions before enabling the relevant allowance rules.

Source: https://support.stripe.com/questions/understand-your-multi-currency-settlement-fees

For each completed tester-tip charge, the integration reads Stripe's connected-account Charge field `payment_method_details.card.country` and stores the two-letter issuing country in `tester_tips.stripe_card_country` with a timestamp. The private test UI's selected card country is only a test scenario; it is not used as payment evidence and cannot overwrite the country returned by Stripe. If Stripe does not return a valid country, the ledger remains blank rather than inferring it from the tester's payout country or the developer's selection.

## Connect pricing model

Stripe's UK Connect pricing page says that, under **Stripe handles pricing**, Stripe bills connected accounts directly for payment processing and there are no platform account, payout-volume, tax-reporting or per-payout fees. The same page separately lists cross-border payout fees starting at 0.25% of payout volume under both pricing models.

Playtested's implementation uses direct charges on the connected Merchant account rather than a platform charge followed by a transfer to the tester. The charge therefore settles in the connected account's balance. Do not automatically add a 0.25% cross-border payout allowance to every transaction: Stripe must confirm whether the cross-border payout line applies to this direct-charge/application-fee arrangement, including the application-fee movement back to the UK platform.

## Required verification before pricing rules can be enabled

For each connected-account country and each supported charge/settlement currency, obtain written confirmation of:
1. Exact connected-account card rates for UK, EEA and other international card origins.
2. Whether the GBP charge settles as GBP or is automatically converted into the connected account's default currency.
3. The exact currency-conversion fee and whether an additional multi-currency settlement or payout fee applies.
4. Whether the Connect cross-border payout charge applies to this direct-charge flow or to application-fee transfers.
5. Who pays non-refundable processing fees after a refund, and how dispute fees and losses are allocated.
6. Whether this UK platform is enabled to create and operate the relevant connected-account country in this exact integration.

## What sandbox testing can and cannot establish

The private sandbox can validate Stripe-hosted onboarding, account capability state, Checkout creation, connected-account charge handling, webhook delivery, refunds and dispute-event handling. It records the BalanceTransaction fields returned by Stripe, including any fee, currencies, exchange rate and fee details.

**Do not treat test-mode BalanceTransaction fees as live processing prices.** Stripe test payments simulate payment flows and do not move real money. A zero or simulated fee in test mode is not evidence that the corresponding live transaction is free, nor does it establish the negotiated rate for this Stripe account. The test transaction is technical integration evidence only.

Set production processing allowances from Stripe's account-specific written pricing confirmation and the applicable published country/card-origin schedule. Use sandbox records to validate the shape and currency handling of the fee data and to exercise the refund/reconciliation logic, not to infer live fee amounts. Once the rates are confirmed, configure the evidence-backed rules and run a second sandbox pass to validate the calculation and the three-leg reimbursement/unused-allowance workflow.

## Release preparation status (16 December 2026)

### UK Standard-account release branch

- PR #249 is still a draft and has not been merged. Its Stripe managed-pricing workflow, privacy workflow and wider Merge 26.1 release-readiness workflow all pass on head `27d4e584a8f3276e4270b3ac1cc13d64e7cb48fb`.
- Production tipping remains paused. No PR #249 migrations have been applied to production and no live Stripe account has been changed.
- Render's production service has the required Stripe environment-variable names present (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_CONNECT_WEBHOOK_SECRET`). The preview service uses separate sandbox Stripe variables. Secret values were not read or exposed.
- Render production still deploys `v11` (latest live commit `2b2c393ba6baa3b111cf2148c144b3a71632250f`); the preview service remains on `feature/private-tip-sandbox` (latest live commit `fe549fa8e149b77ea0b9c297c30a397d3de262e5`). Neither PR #249 nor PR #271 has been deployed.
- Production has one successful paid £5 tip (£6.70 total) and one failed attempt. The failed attempt has no Checkout Session, PaymentIntent or Charge reference.
- Production has zero enabled processing-allowance rules, so new tips cannot proceed using unverified pricing.
- The production account table contains 25 existing V2 merchant mappings (6 active, 5 pending, 14 restricted). The new Standard account mapping is separate; the old mappings are preserved and are not silently reused.
- The historical successful payment is valid. Its Charge ID and actual Stripe fee snapshot were not saved in the ledger, so its fee evidence is still needed for final reconciliation. This is not a code-build blocker.

### International currency work

- Draft PR #271 is stacked on PR #249. It adds country-to-currency mapping for UK, US, Canada and the supported EEA payout countries, ECB reference-rate helpers, settlement-currency-aware fee rules, a dedicated UK-card band for EEA payout accounts, and settlement-currency evidence checks in checkout recovery and the webhook.
- PR #271 deliberately keeps production quote and checkout GBP-only. It does not enable non-GBP payments.
- Local-currency checkout and the platform-side application-fee/refund BalanceTransaction reconciliation are not yet production-ready. Non-GBP corridors must remain blocked until the actual platform FX costs, fee-refund legs and minimum retained GBP margin are proven.

### Remaining release sequence

1. Merge and deploy PR #249 only after the user authorises it. Apply its migrations to production only as part of that approved release; keep the emergency pause active.
2. Verify the new Standard onboarding flow with the user's tester account. Confirm Stripe returns the expected account country, `fees_collector=stripe`, `losses_collector=stripe`, full dashboard access, active card-payments capability and active Stripe Balance Payouts capability.
3. Confirm the newly created connected account is on Stripe-managed pricing in the live Stripe Dashboard and does not incur the old £2 monthly active-account fee or per-payout charges.
4. Verify one controlled GBP live payment, actual Stripe processing fee, tester reimbursement and unused-allowance refund. Keep tipping paused until all legs reconcile.
5. Reconcile the historical successful £5 payment using its live PaymentIntent/Charge/BalanceTransaction evidence.
6. Only then consider unpausing UK tipping. Treat international rollout as a separate release after local-currency checkout and platform-side FX/refund reconciliation pass.

## Sources

- UK online card rates: https://stripe.com/gb/pricing
- EEA online card rates: https://stripe.com/en-de/payments/pricing
- US online card rates: https://stripe.com/payments/pricing
- Canada online card rates: https://stripe.com/en-ca/payments/pricing
- UK Stripe Connect pricing: https://stripe.com/gb/connect/pricing
- Stripe global supported countries: https://stripe.com/global
- Stripe cross-border connected-account payout guidance: https://support.stripe.com/questions/pay-out-to-connected-accounts-in-other-countries?locale=en-GB
