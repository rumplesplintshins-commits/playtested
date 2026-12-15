import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const baseMigration = await readFile(new URL(
  "../supabase/migrations/20261213203809_tester_tip_processing_allowance_rules.sql",
  import.meta.url,
), "utf8");
const sandboxOnlyMigration = await readFile(new URL(
  "../supabase/migrations/20261214230000_tester_tip_disable_public_list_price_rules.sql",
  import.meta.url,
), "utf8");
const verificationGuardMigration = await readFile(new URL(
  "../supabase/migrations/20261214231000_tester_tip_allowance_verified_reference_guard.sql",
  import.meta.url,
), "utf8");
const settlementCurrencyMigration = await readFile(new URL(
  "../supabase/migrations/20261215205000_tester_tip_settlement_currency_allowance_rules.sql",
  import.meta.url,
), "utf8");
const db = new PGlite();

try {
  await db.exec(`
    CREATE SCHEMA playtested_studios;
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
  `);
  await db.exec(baseMigration);
  await db.exec(verificationGuardMigration);
  await db.exec(settlementCurrencyMigration);

  await db.query(`
    INSERT INTO playtested_studios.tester_tip_processing_allowance_rules
      (payout_country,charge_currency,settlement_currency,card_origin,processing_rate_bps,processing_fixed_pence,
       fx_rate_bps,fx_fixed_pence,enabled,verification_reference,verification_notes)
    VALUES
      ('GB','gbp','gbp','domestic',280,20,0,0,true,'https://stripe.com/gb/pricing','Public UK list price'),
      ('GB','gbp','gbp','eea',250,20,0,0,true,'https://stripe.com/gb/pricing','Public EEA list price'),
      ('US','gbp','usd','domestic',290,30,100,0,true,'https://stripe.com/payments/pricing','Public US list price'),
      ('CA','gbp','cad','domestic',290,25,200,0,true,'https://stripe.com/en-ca/payments/pricing','Public Canadian list price'),
      ('GB','gbp','gbp','unknown',190,20,0,0,true,'ACCOUNT_VERIFIED:2026-12-14:Stripe Connect support confirmation','Account-specific written confirmation');
  `);

  await db.exec(sandboxOnlyMigration);

  const result = await db.query(`
    SELECT payout_country,card_origin,enabled,verification_reference
    FROM playtested_studios.tester_tip_processing_allowance_rules
    ORDER BY payout_country,card_origin
  `);

  const publicRows = result.rows.filter(row => !String(row.verification_reference).startsWith("ACCOUNT_VERIFIED:"));
  assert.equal(publicRows.length, 4);
  assert.ok(publicRows.every(row => row.enabled === false),
    "public Stripe list-price baselines must never be enabled for live checkout");
  assert.ok(publicRows.every(row => String(row.verification_reference).startsWith("SANDBOX_ONLY:")),
    "public baselines must be explicitly marked for the private sandbox only");

  const domesticRule = await db.query(
    "SELECT * FROM public.tester_tip_get_processing_allowance_rule('GB','gbp','gbp','domestic')",
  );
  assert.equal(domesticRule.rows.length, 1);
  assert.equal(domesticRule.rows[0].settlement_currency, "gbp");
  const wrongSettlement = await db.query(
    "SELECT * FROM public.tester_tip_get_processing_allowance_rule('GB','gbp','usd','domestic')",
  );
  assert.equal(wrongSettlement.rows.length, 0,
    "a pricing rule must not be reused when the connected account settles in another currency");

  const verified = result.rows.find(row => String(row.verification_reference).startsWith("ACCOUNT_VERIFIED:"));
  assert.ok(verified);
  assert.match(String(verified.verification_reference), /^ACCOUNT_VERIFIED:\d{4}-\d{2}-\d{2}:/);
  assert.equal(verified.enabled, true,
    "a dated account-specific pricing confirmation must remain usable by the live quote route");

  await assert.rejects(
    db.query(`
      INSERT INTO playtested_studios.tester_tip_processing_allowance_rules
        (payout_country,charge_currency,settlement_currency,card_origin,processing_rate_bps,processing_fixed_pence,
         fx_rate_bps,fx_fixed_pence,enabled,verification_reference,verification_notes)
      VALUES ('US','gbp','usd','unknown',290,30,100,0,true,
        'https://stripe.com/payments/pricing','Unverified published list price')
    `),
    /check constraint/i,
    "the database must reject an enabled public list-price URL even if a caller sets enabled=true",
  );

  const liveQuote = await readFile(new URL("../app/api/tester-tips/quote/route.ts", import.meta.url), "utf8");
  const liveAllowance = await readFile(new URL("../lib/tester-tips/processing-allowance.ts", import.meta.url), "utf8");
  const sandboxCheckout = await readFile(new URL("../app/api/tester-tips/sandbox/checkout/route.ts", import.meta.url), "utf8");
  assert.match(liveQuote, /calculateTesterTipProcessingAllowancePence\(/,
    "live checkout must use the shared verified allowance calculator");
  assert.ok(liveAllowance.includes("ACCOUNT_VERIFIED") && liveAllowance.includes("STRIPE_SUPPORT_CASE"),
    "live processing allowances must accept only account-verified or Stripe support evidence");
  assert.ok(liveAllowance.includes("\\d{4}-\\d{2}-\\d{2}"),
    "live verification references must include a date");
  assert.ok(liveAllowance.includes("(!rule.enabled && !hasSandboxOnlyReference)") &&
    liveAllowance.includes("(!hasAccountVerification && !hasSandboxOnlyReference)"),
    "public list-price URLs must not authorize live checkout; disabled sandbox-only rates require explicit sandbox opt-in");
  assert.match(verificationGuardMigration, /ACCOUNT_VERIFIED\|STRIPE_SUPPORT_CASE/);
  assert.match(sandboxCheckout, /verificationReference\.startsWith\("SANDBOX_ONLY:"\)/,
    "only the private sandbox may use public list-price estimates");
  assert.match(sandboxCheckout, /allowSandboxOnlyReference: hasSandboxOnlyEstimate/,
    "only the private sandbox may explicitly opt in to sandbox-only pricing references");
  assert.match(liveQuote, /loadTesterTipSettlementCurrency/,
    "live quote must read the connected account settlement currency from Stripe");
  assert.match(liveQuote, /p_settlement_currency: settlementCurrency/,
    "live quote must match the exact settlement-currency pricing rule");
  assert.match(sandboxCheckout, /loadTesterTipSettlementCurrency/,
    "sandbox quote must read the actual test-account settlement currency");
  assert.match(sandboxCheckout, /p_settlement_currency: settlementCurrency/,
    "sandbox quote must match the exact settlement-currency pricing rule");


  console.log("PASS Stripe rate separation: public list prices are sandbox-only; account-verified rules remain eligible for live pricing.");
} finally {
  await db.close();
}
