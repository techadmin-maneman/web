// Meta's cost by day and campaign (docs/decisions/0400-ad-spend-from-the-ad-accounts.md): the ad account's insights,
// a row a campaign a day, under the system user's token the Converted clients list is kept with. The token goes in a
// header, so no URL a proxy logs holds it.

import { z } from "zod";
import { CALLS_PER_ACCOUNT, type AdSpendSettings } from "../../config/ad-spend.ts";
import { GRAPH_VERSION, refusalOf } from "../conversions/meta.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import type { AdAccount, DaysCost } from "./index.ts";

const TIMEOUT_MS = 15_000;
/** The most rows Meta gives a page here: 30 days of 16 campaigns. */
const PAGE_ROWS = 500;
/** Every state a campaign can be in: Meta leaves the archived and the deleted out unless they are asked for. */
const ANY_STATUS = ["ACTIVE", "PAUSED", "ARCHIVED", "DELETED", "IN_PROCESS", "WITH_ISSUES"];

const PageSchema = z.object({
  data: z.array(
    z.object({
      campaign_id: z.string(),
      campaign_name: z.string(),
      spend: z.coerce.number().nonnegative(),
      date_start: z.iso.date(),
      account_currency: z.string(),
    }),
  ),
  paging: z.object({ cursors: z.object({ after: z.string() }).optional(), next: z.string().optional() }).optional(),
});

type Page = z.infer<typeof PageSchema>;

export function createMetaAdAccount(
  account: NonNullable<AdSpendSettings["meta"]>,
  deps: VendorFetchDependencies,
): AdAccount {
  const page = async (from: string, to: string, after: string | null): Promise<Page | { readonly error: string }> => {
    const query = new URLSearchParams({
      level: "campaign",
      time_increment: "1",
      time_range: JSON.stringify({ since: from, until: to }),
      fields: "campaign_id,campaign_name,spend,account_currency",
      filtering: JSON.stringify([{ field: "campaign.effective_status", operator: "IN", value: ANY_STATUS }]),
      limit: String(PAGE_ROWS),
      ...(after === null ? {} : { after }),
    });
    const answer = await vendorFetch(
      deps,
      { vendor: "meta-ads", step: "daily_cost", timeoutMs: TIMEOUT_MS },
      `https://graph.facebook.com/${GRAPH_VERSION}/act_${account.accountId}/insights?${query.toString()}`,
      { headers: { Authorization: `Bearer ${account.token}` } },
    );
    if (answer instanceof VendorUnreachable) return { error: answer.message };
    const body: unknown = await answer.json().catch(() => null);
    if (!answer.ok) return { error: refusalOf(body, answer.status, account.token) };
    const read = PageSchema.safeParse(body);
    return read.success ? read.data : { error: "an answer we cannot read" };
  };
  return {
    async read({ from, to }) {
      const rows: DaysCost[] = [];
      let after: string | null = null;
      for (let read = 0; read < CALLS_PER_ACCOUNT; read += 1) {
        const found = await page(from, to, after);
        if ("error" in found) return found;
        const other = found.data.find((row) => row.account_currency !== "INR");
        if (other !== undefined) return { error: `the account is in ${other.account_currency}, not rupees` };
        rows.push(
          ...found.data.map((row) => ({
            day: row.date_start,
            campaignId: row.campaign_id,
            campaign: row.campaign_name,
            amount: row.spend * 100,
          })),
        );
        after = found.paging?.next === undefined ? null : (found.paging.cursors?.after ?? null);
        if (after === null) return { rows };
      }
      return { error: `more than ${String(CALLS_PER_ACCOUNT)} pages of costs` };
    },
  };
}
