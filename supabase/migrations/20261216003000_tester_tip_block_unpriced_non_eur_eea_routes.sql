-- Do not show public-price estimates for EEA accounts whose settlement
-- currency is not EUR until the country-specific local fixed card fee has
-- been converted and verified. France and other EUR-settling EEA routes stay
-- available in the private sandbox.
BEGIN;

UPDATE playtested_studios.tester_tip_processing_allowance_rules
SET verification_reference = 'UNPRICED_SANDBOX_ONLY:' || payout_country || ':' || settlement_currency,
    verification_notes = coalesce(verification_notes, '') ||
      E'\nBlocked from sandbox quoting: this EEA account settles in a non-EUR currency and the local fixed card fee has not been individually converted and verified. No payment estimate or checkout is permitted.'
WHERE payout_country IN ('CZ','DK','HU','LI','NO','PL','RO','SE')
  AND charge_currency = 'gbp'
  AND verification_reference LIKE 'SANDBOX_ONLY:%';

NOTIFY pgrst,'reload schema';
COMMIT;
