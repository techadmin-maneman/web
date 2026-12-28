// What a line of the Timeline is (./timeline.ts), by its kind, and what its readers share.

import type { VisitType } from "../../config/visit-types.ts";
import type { Answer, AskOutcome, ToldResult } from "../../policy/calls.ts";
import type { ChannelCode } from "../../policy/channels.ts";
import type { CONSENT_STATES, ConsentPurpose, ConsentSource } from "../../policy/consents.ts";
import type { Ask } from "../../policy/flow-asks.ts";
import type { ContactOutcome, ContactWay } from "../../policy/leads.ts";
import type { TaskExitHow, TaskGroup } from "../../policy/tasks.ts";
import type { LedTo } from "../calls/call-tasks.ts";
import type { ToldLate, VisitOfCall } from "../calls/came-of-calls.ts";
import type { CallToUs } from "../calls/told-of-calls.ts";
import type { RefundReason } from "../money/custom-order-refunds.ts";

export const TIMELINE_SIDES = ["client", "staff", "technician", "assistant", "nobody"] as const;

/** Who a line is by: the client, a member of staff by e-mail, a technician by name, our assistant on a call, or nobody we can name. */
export interface TimelineBy {
  readonly side: (typeof TIMELINE_SIDES)[number];
  readonly name: string | null;
}

interface Line {
  readonly id: string;
  readonly at: string;
  readonly by: TimelineBy;
}

export const VISIT_EVENTS = ["booked", "moved", "cancelled", "done", "partial", "not_home", "ended"] as const;
export const STAGE_EVENTS = ["reached_us", "tagged", "untagged", "fitted", "lost", "reopened"] as const;
export const ORDER_EVENTS = ["placed", "cancelled"] as const;

export const LEAD_SOURCES = ["form", "tryon", "waitlist", "whatsapp", "phone", "instagram"] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

/** What a call was to find out, each with its answer; null where it is not known. */
type Found = { readonly name: string; readonly type: Ask["type"]; readonly answer: Answer | null }[];

export type TimelineLine =
  | (Line & {
      readonly kind: "contact";
      readonly way: ContactWay;
      readonly outcome: ContactOutcome;
      readonly text: string | null;
    })
  /** A call by the assistant (./call-lines.ts): which of its flow's calls it was, and what it asked with their answers. */
  | (Line & {
      readonly kind: "call";
      readonly flow: string;
      readonly nth: number;
      readonly result: ToldResult;
      readonly text: string | null;
      /** How long they spoke; 0 where nobody did. */
      readonly seconds: number;
      readonly tries: number;
      readonly tries_most: number;
      readonly found: Found;
    })
  /** A call they made to us (./call-lines.ts), the tasks it left Care, and the visit it booked or moved. */
  | (Line &
      CallToUs & {
        readonly kind: "call_to_us";
        readonly found: Found;
        readonly led_to: (LedTo | ToldLate)[];
        readonly visit: VisitOfCall | null;
      })
  /** What came of a call to a number nobody had proved (./ask-lines.ts), and which of its flow's calls it was. */
  | (Line & {
      readonly kind: "call_ask";
      readonly flow: string;
      readonly nth: number;
      readonly outcome: AskOutcome;
    })
  /** A message a flow sent (./flow-message-lines.ts), by its kind; its words are null where they were not kept. */
  | (Line & {
      readonly kind: "message";
      readonly message: string;
      /** The name ops gave one they wrote; null for one of ours. */
      readonly called: string | null;
      readonly flow: string;
      readonly text: string | null;
    })
  /** `due`: when they are contacted next; null where the entry kept only that one was set. */
  | (Line & { readonly kind: "follow_up"; readonly due: string | null })
  | (Line & {
      readonly kind: "stage";
      readonly event: (typeof STAGE_EVENTS)[number];
      readonly source: LeadSource | null;
      readonly channel: ChannelCode | null;
      /** The campaign link they came through, or were tagged to or off; null for one deleted since. */
      readonly campaign: string | null;
      /** Of one lost: why, in the list's words, and their own. */
      readonly reason: string | null;
      readonly text: string | null;
    })
  | (Line & {
      readonly kind: "chat";
      readonly on: "whatsapp" | "instagram";
      readonly messages: number;
      readonly text: string | null;
    })
  | (Line & {
      readonly kind: "task";
      readonly event: "opened" | "closed";
      readonly group: TaskGroup;
      /** A task written by hand: its words. */
      readonly text: string | null;
      readonly opened_at: string;
      /** Of one closed: how it left, and why where it was closed by hand; null for one that left before exits. */
      readonly how: TaskExitHow | null;
      readonly reason: string | null;
    })
  | (Line & {
      readonly kind: "visit";
      readonly event: (typeof VISIT_EVENTS)[number];
      readonly visit_id: string;
      readonly type: VisitType;
      /** When the visit starts, after the change on one moved. */
      readonly start: string;
      readonly was_start: string | null;
      readonly text: string | null;
    })
  | (Line & {
      readonly kind: "payment";
      readonly event: "paid" | "refunded";
      readonly amount: number;
      readonly method: string | null;
      readonly reference: string | null;
      readonly late_fee: boolean;
      readonly visit_type: VisitType | null;
      /** Why it was given back, in staff's words. */
      readonly text: string | null;
      /** The custom order it was for, by its number; and why that was given back, one of the reasons it may be. */
      readonly order: number | null;
      readonly order_refunded: RefundReason | null;
    })
  | (Line & {
      readonly kind: "order";
      readonly event: (typeof ORDER_EVENTS)[number];
      readonly number: number;
      readonly product: string;
      readonly width_in: number;
      readonly length_in: number;
    })
  | (Line & { readonly kind: "try_on"; readonly stage: string | null; readonly colour: string | null })
  | (Line & {
      readonly kind: "consent";
      readonly purpose: ConsentPurpose;
      /** Read by a console page loaded before `state` was answered. */
      readonly granted: boolean;
      readonly state: (typeof CONSENT_STATES)[number];
      readonly source: ConsentSource | null;
    })
  | (Line & { readonly kind: "note"; readonly in_chat: boolean; readonly text: string });

/** The most lines of one kind read; a person has far fewer. */
const MOST = 500;
/** The newest of a kind, by the column `at` names. */
export const newest = (at: string): string => `ORDER BY ${at} DESC LIMIT ${String(MOST)}`;

export const CLIENT: TimelineBy = { side: "client", name: null };
export const NOBODY: TimelineBy = { side: "nobody", name: null };
export const ON_A_CALL: TimelineBy = { side: "assistant", name: null };
/** Staff by e-mail; what a job of ours did is by nobody. */
export const staff = (email: string | null): TimelineBy =>
  email?.includes("@") === true ? { side: "staff", name: email } : NOBODY;
export const technician = (name: string | null): TimelineBy => (name === null ? NOBODY : { side: "technician", name });

/** A person's rows of one statement, which binds their ID as ?1, and after it whatever else it asks. */
export async function rowsOf<Row>(db: D1Database, sql: string, ...binds: [string, ...string[]]): Promise<Row[]> {
  return (
    await db
      .prepare(sql)
      .bind(...binds)
      .all<Row>()
  ).results;
}

export const NO_STAGE = { source: null, channel: null, campaign: null, reason: null, text: null } as const;
