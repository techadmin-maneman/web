// Growth's task for a call that waits for a yes (docs/decisions/0446-who-may-be-called.md): its queue, which holds one
// from when it is asked about until there is nothing left to decide, and what one decides by, read as it is opened.

import { HOUR_MS } from "../../lib/durations.ts";
import { firstNameOf } from "../../lib/names.ts";
import { scriptFor } from "../../policy/call-words.ts";
import { clientChannelSql, type ChannelCode } from "../../policy/channels.ts";
import type { CallWords } from "../../policy/flows.ts";
import { campaignSql } from "../attribution/person-link.ts";
import type { LeadSince } from "../clients/lead-since.ts";
import { clientCityOf, clientPincodeOf } from "../clients/places.ts";
import { closesSql, waitsForYesSql } from "./call-asks.ts";
import { stepSql } from "./calls.ts";

/** Which of its flow's calls call `c` is, from 1. */
export const nthSql = (
  c: string,
): string => `(SELECT COUNT(*) FROM flow_versions v, json_each(v.definition, '$.steps') s
    WHERE v.flow_id = ${c}.flow_id AND v.version = ${c}.flow_version AND s.value ->> '$.kind' = 'call'
      AND s.key <= (SELECT own.key FROM json_each(v.definition, '$.steps') own WHERE own.value ->> '$.id' = ${c}.flow_step))`;

const CHANNEL = `COALESCE(${clientChannelSql("pa")}, 'direct')`;

/** The queue asks of each call itself whether it still waits, so a task goes at once and not at the next minute. */
export const CALL_TO_AGREE = {
  group: "call_this_number",
  sql: `SELECT 'call_this_number' AS "group", a.id AS id, a.person_id AS person_id, pe.name AS person_name, NULL AS detail,
         json_object('flow', c.flow_id, 'flow_name', f.name, 'step', c.flow_step, 'nth', ${nthSql("c")}, 'channel', ${CHANNEL}) AS facts,
         a.asked_at AS since, (SELECT ${closesSql("c")} FROM flow_steps_done d WHERE d.run_id = c.flow_run_id AND d.step = c.flow_step) AS due_by,
         '' AS episode
    FROM call_asks a JOIN calls c ON c.id = a.call_id JOIN flows f ON f.id = c.flow_id JOIN people pe ON pe.id = a.person_id
    LEFT JOIN person_attribution pa ON pa.person_id = a.person_id
   WHERE a.outcome IS NULL AND a.number_left_at IS NULL AND ${waitsForYesSql("c", "?1")}`,
  binds: ({ now }: { readonly now: string }): readonly string[] => [now],
} as const;

/** What Growth decide by: who left the number, how, and what the call would say to them. */
export interface AskShown {
  readonly mobile: string;
  readonly channel: ChannelCode;
  readonly campaign: string | null;
  /** When they last left their details with us, and where; null for someone with no lead. */
  readonly left: { readonly at: string; readonly source: LeadSince["source"] } | null;
  readonly pincode: string | null;
  readonly city: string | null;
  readonly loss_extent: string | null;
  /** The script in each language as they would hear it; null for one not written, or that says a name they have not given. */
  readonly says: { readonly en: string | null; readonly hi: string | null };
}

type Row = Omit<AskShown, "left" | "says"> & {
  readonly name: string;
  readonly last_lead: string | null;
  readonly script: string | null;
};

/** What they last gave of one thing a lead keeps. */
const lastLeft = (column: "loss_extent" | "pincode"): string =>
  `(SELECT l.${column} FROM leads l WHERE l.person_id = p.id AND l.${column} IS NOT NULL ORDER BY l.created_at DESC LIMIT 1)`;

/** How long an ask is shown once it has ended, for whoever has its task open or on a list read before. */
const SHOWN_AFTER_MS = HOUR_MS;

/** An ask as its task shows it; null for none, one ended a while ago, or one whose person is erased or has another number now. */
export async function askShown(db: D1Database, id: string, now: Date): Promise<AskShown | null> {
  const row = await db
    .prepare(
      `SELECT p.name, p.mobile_e164 AS mobile, ${CHANNEL} AS channel, ${campaignSql("pa")} AS campaign,
         (SELECT json_object('at', l.created_at, 'source', COALESCE(l.source, 'form')) FROM leads l
          WHERE l.person_id = p.id ORDER BY l.created_at DESC LIMIT 1) AS last_lead, ${lastLeft("loss_extent")} AS loss_extent,
         COALESCE(${clientPincodeOf("p")}, ${lastLeft("pincode")}) AS pincode, ${clientCityOf("p")} AS city,
         ${stepSql("c")} ->> '$.script' AS script
       FROM call_asks a JOIN calls c ON c.id = a.call_id JOIN people p ON p.id = a.person_id
       LEFT JOIN person_attribution pa ON pa.person_id = p.id
       WHERE a.id = ?1 AND a.number_left_at IS NULL AND p.erased_at IS NULL
         AND (a.ended_at IS NULL OR a.ended_at > ?2)`,
    )
    .bind(id, new Date(now.getTime() - SHOWN_AFTER_MS).toISOString())
    .first<Row>();
  if (row === null) return null;
  const { name, last_lead: lead, script, ...shown } = row;
  const { en, hi } = script === null ? { en: "", hi: "" } : (JSON.parse(script) as CallWords["script"]);
  const heard = (words: string) => (words.trim() === "" ? null : scriptFor(words, firstNameOf(name)));
  return {
    ...shown,
    left: lead === null ? null : (JSON.parse(lead) as AskShown["left"]),
    says: { en: heard(en), hi: heard(hi) },
  };
}
