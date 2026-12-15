type JsonRecord = Record<string, unknown>;

const asRecord = (value: unknown): JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as JsonRecord
    : {};

/**
 * Resolve the immutable Stripe Accounts v2 responsibility settings used by
 * Playtested direct-charge Merchant accounts. Stripe may expose the dashboard
 * mode as a top-level field or through controller.stripe_dashboard.type.
 */
export function getStripeManagedMerchantPricing(account: unknown): {
  feesCollector: string;
  lossesCollector: string;
  dashboard: string;
  ready: boolean;
} {
  const record = asRecord(account);
  const defaults = asRecord(record.defaults);
  const responsibilities = asRecord(defaults.responsibilities);
  const controller = asRecord(record.controller);
  const stripeDashboard = asRecord(controller.stripe_dashboard);

  const feesCollector = typeof responsibilities.fees_collector === "string"
    ? responsibilities.fees_collector : "unknown";
  const lossesCollector = typeof responsibilities.losses_collector === "string"
    ? responsibilities.losses_collector : "unknown";
  const dashboard = typeof record.dashboard === "string"
    ? record.dashboard
    : typeof stripeDashboard.type === "string" ? stripeDashboard.type : "unknown";

  return {
    feesCollector,
    lossesCollector,
    dashboard,
    ready: feesCollector === "stripe" && lossesCollector === "stripe" && dashboard === "full",
  };
}
