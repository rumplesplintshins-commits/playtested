-- Conservative public-price baselines for private EEA sandbox testing only.
-- Every row remains disabled for live checkout and is tied to the account's
-- local primary settlement currency. Account-specific pricing is still required
-- before any live rule can be enabled.
BEGIN;

WITH payout_accounts(payout_country, settlement_currency) AS (
  VALUES
    ('AT','eur'),('BE','eur'),('BG','eur'),('HR','eur'),('CY','eur'),
    ('CZ','czk'),('DK','dkk'),('EE','eur'),('FI','eur'),('FR','eur'),
    ('DE','eur'),('GR','eur'),('HU','huf'),('IE','eur'),('IT','eur'),
    ('LV','eur'),('LI','chf'),('LT','eur'),('LU','eur'),('MT','eur'),
    ('NL','eur'),('NO','nok'),('PL','pln'),('PT','eur'),('RO','ron'),
    ('SK','eur'),('SI','eur'),('ES','eur'),('SE','sek')
),
card_bands(card_origin, processing_rate_bps) AS (
  VALUES
    ('eea', 280),          -- EEA premium-card ceiling
    ('uk', 250),           -- UK-issued card on an EEA account
    ('international',315)  -- US/Canada and other supported non-EEA card regions
)
INSERT INTO playtested_studios.tester_tip_processing_allowance_rules (
  payout_country, charge_currency, settlement_currency, card_origin,
  processing_rate_bps, processing_fixed_pence, fx_rate_bps, fx_fixed_pence,
  enabled, verification_reference, verification_notes
)
SELECT
  p.payout_country,
  'gbp',
  p.settlement_currency,
  b.card_origin,
  b.processing_rate_bps,
  30,
  200,
  0,
  false,
  'SANDBOX_ONLY: https://stripe.com/en-de/payments/pricing',
  'Public EEA pricing baseline for isolated sandbox estimates only. Uses a conservative 30p GBP fixed-fee allowance and 2% GBP-to-account-settlement conversion estimate. Card bands: EEA premium-card ceiling 2.8%; UK-issued card 2.5%; other supported international card 3.15%. This is not account-specific negotiated pricing and must never authorize live checkout.'
FROM payout_accounts p
CROSS JOIN card_bands b
ON CONFLICT (payout_country, charge_currency, settlement_currency, card_origin) DO NOTHING;

COMMIT;
