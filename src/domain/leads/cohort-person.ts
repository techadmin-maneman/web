// What a cohort's list shows of each person, whichever kind of cohort it is
// (docs/decisions/0423-cohorts-by-the-day-they-joined.md).

import { clientChannelSql, type ChannelCode } from "../../policy/channels.ts";
import type { CohortStatus } from "../../policy/lead-groups.ts";
import { campaignSql } from "../attribution/person-link.ts";
import { clientCityOf } from "../clients/places.ts";
import { REACH, type Reached } from "../privacy/reached-by.ts";
import { lastMessagedSql } from "./cohort-status.ts";
import { joinedSql } from "./joined.ts";
import { lastContactColumns, type LastContactRow } from "./last-contact.ts";

export interface CohortPersonRow extends LastContactRow {
  readonly id: string;
  readonly name: string;
  readonly mobile_e164: string;
  readonly status: CohortStatus;
  readonly city: string | null;
  readonly channel: ChannelCode;
  readonly campaign: string | null;
  /** When they first reached us, which may be long before they came into a PostHog cohort. */
  readonly joined_at: string;
  /** When a cohort's message last went to them. */
  readonly messaged_at: string | null;
  readonly reach: Reached;
}

/** Those columns but the status, which each kind of cohort tells its own way, over `client` and their attribution `pa`. */
export const COHORT_PERSON = `client.id, client.name, client.mobile_e164, ${clientCityOf("client")} AS city,
    COALESCE(${clientChannelSql("pa")}, 'direct') AS channel, ${campaignSql("pa")} AS campaign,
    ${joinedSql("client")} AS joined_at, ${lastContactColumns("client.id")},
    ${lastMessagedSql("client.id")} AS messaged_at, ${REACH} AS reach`;
