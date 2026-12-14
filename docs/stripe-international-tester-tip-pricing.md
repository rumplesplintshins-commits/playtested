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

## Sandbox evidence required

The private sandbox now has a fee-discovery path that can make a test-mode charge without adding a guessed processing allowance. It records the connected account's actual Stripe BalanceTransaction fee, charge currency, settlement currency, exchange rate and fee details.

That first discovery charge is not the production pricing model and does not prove the final developer-funded reimbursement. For each corridor, use the recorded evidence plus Stripe's account-specific pricing confirmation to configure a conservative allowance, then perform a second sandbox test that verifies the full reimbursement and unused-allowance return.

## Sources

- UK online card rates: https://stripe.com/gb/pricing
- EEA online card rates: https://stripe.com/en-de/payments/pricing
- US online card rates: https://stripe.com/payments/pricing
- Canada online card rates: https://stripe.com/en-ca/payments/pricing
- UK Stripe Connect pricing: https://stripe.com/gb/connect/pricing
- Stripe global supported countries: https://stripe.com/global
- Stripe cross-border connected-account payout guidance: https://support.stripe.com/questions/pay-out-to-connected-accounts-in-other-countries?locale=en-GB
