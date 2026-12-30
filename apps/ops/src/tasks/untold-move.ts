import { dayTime } from "@maneman/web-kit/plain-date";
import { tasks } from "../content.ts";

/** What an untold move's task turns on, as the API gives it. */
interface UntoldMove {
  readonly starts_at: string;
  readonly reason: "no_consent" | "not_sent";
  readonly said_no?: boolean | undefined;
  readonly number_wrong?: boolean | undefined;
}

/** A move the client has not heard of: the start it moved to, then why they were not told. */
export function untoldMoveOf({ starts_at: start, reason, ...why }: UntoldMove): string {
  const copy = tasks.subs.untold_move;
  const when = dayTime(start);
  if (why.number_wrong === true) return copy.number_wrong(when);
  if (reason === "not_sent") return copy.not_sent(when);
  return why.said_no === false ? copy.not_told(when) : copy.no_consent(when);
}
