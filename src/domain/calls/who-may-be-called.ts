// Who the assistant may call (docs/decisions/0446-who-may-be-called.md): someone who has not asked us to stop, on a number
// they showed to be theirs, that we have spoken to them on, or that Growth said yes to.

import { askedNotSql } from "../../lib/asked-not.ts";
import { hasNumberSql } from "../../lib/mobile.ts";
import { numberProvedSql } from "../clients/number-checked.ts";
import { mayBeCalledSql } from "../messages/call-stops.ts";

/** That the person in the row `p` may be called at all. */
export const mayCallThemSql = (p: string): string =>
  `${p}.erased_at IS NULL AND ${hasNumberSql(`${p}.mobile_e164`)} AND NOT ${askedNotSql(`${p}.id`)} AND ${mayBeCalledSql(`${p}.id`)}`;

/** That Growth said yes to the number of the person in the row `p`: for good, until they ask us to stop or change it. */
const agreedToSql = (p: string): string => `EXISTS (SELECT 1 FROM call_asks agreed
  WHERE agreed.person_id = ${p}.id AND agreed.outcome = 'call' AND agreed.number_left_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM call_stops since WHERE since.person_id = ${p}.id AND since.at >= agreed.ended_at))`;

/** That we have already spoken to the person in the row `p`, on a call of theirs, on the number they still have. */
const spokenToSql = (p: string): string => `EXISTS (SELECT 1 FROM calls spoke WHERE spoke.person_id = ${p}.id
  AND spoke.made_to_us = 1 AND spoke.on_their_number = 1 AND spoke.number_left_at IS NULL AND spoke.state = 'ended'
  AND spoke.result IN ('done', 'asked_for_person', 'call_later'))`;

/**
 * That the number of the person in the row `p` may be rung without asking Growth: they proved it is theirs, we have already
 * spoken to them on it, or Growth said yes to it.
 */
export const mayRingSql = (p: string): string => `(${numberProvedSql(p)} OR ${spokenToSql(p)} OR ${agreedToSql(p)})`;
