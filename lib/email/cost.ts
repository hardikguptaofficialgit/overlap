/**
 * Cost model constants for email discovery and verification methods.
 *
 * Assumptions (rough industry ranges for 1,000 founder lookups):
 * - DIY (pattern + MX): ~$0 compute using local pattern generation and DNS MX
 *   lookups; only candidate/operator time is spent. Catch-all cannot be known
 *   without SMTP probing.
 * - Paid verifier: ~$15-$40 per 1,000 checks via single-address verification
 *   APIs (SMTP/catch-all checks after generating patterns).
 * - Contact-data tools: ~$300+ per 1,000 founders across B2B enrichment/contact
 *   database subscriptions and credit packs.
 */

export interface EmailCostMethod {
  id: "diy" | "verifier" | "contact_db";
  label: string;
  costPer1kLabel: string;
  minUsdPer1k: number;
  maxUsdPer1k: number | null;
  note: string;
}

export const EMAIL_COST_THIS_CHECK_USD = 0;
export const EMAIL_COST_THIS_CHECK_LABEL = "this check: $0, scaled by method";

export const EMAIL_COST_METHODS: readonly EmailCostMethod[] = [
  {
    id: "diy",
    label: "DIY (pattern + MX)",
    costPer1kLabel: "$0",
    minUsdPer1k: 0,
    maxUsdPer1k: 0,
    note: "DNS MX lookup + pattern math; time only",
  },
  {
    id: "verifier",
    label: "Paid verifier",
    costPer1kLabel: "$15-$40",
    minUsdPer1k: 15,
    maxUsdPer1k: 40,
    note: "Per-check verification API credits",
  },
  {
    id: "contact_db",
    label: "Contact-data tools",
    costPer1kLabel: "$300+",
    minUsdPer1k: 300,
    maxUsdPer1k: null,
    note: "Seat + founder contact credit packs",
  },
] as const;

export interface EmailCostSummary {
  thisCheckUsd: number;
  thisCheckLabel: string;
  methods: readonly EmailCostMethod[];
}

export function getEmailCostSummary(): EmailCostSummary {
  return {
    thisCheckUsd: EMAIL_COST_THIS_CHECK_USD,
    thisCheckLabel: EMAIL_COST_THIS_CHECK_LABEL,
    methods: EMAIL_COST_METHODS,
  };
}
