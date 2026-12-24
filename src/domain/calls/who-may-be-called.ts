// Who the assistant may call (docs/decisions/0447-who-may-be-called.md): someone who has not asked us to stop, on a number
// they showed to be theirs or Growth said yes to.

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

/** That the number of the person in the row `p` may be rung: they proved it is theirs, or Growth said yes to it. */
export const mayRingSql = (p: string): string => `(${numberProvedSql(p)} OR ${agreedToSql(p)})`;
