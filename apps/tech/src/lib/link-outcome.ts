/** Whether the API answered that a payment link did not go: not texted, refused, or an outcome this build does not know. */
export const linkNotSent = (outcome: string): boolean => !["sent", "resent", "paid", "closed"].includes(outcome);

/** What the presses to send a link came to: said in red, not sent as far as the API said, or perhaps sent. */
export interface LinkSends {
  readonly wrong: boolean;
  readonly notSent: boolean;
  /** The last press's answer never came, or was not the API's: the text may have gone. */
  readonly unsure: boolean;
}

export const NONE_FAILED: LinkSends = { wrong: false, notSent: false, unsure: false };

/** The codes that do not say whether the text went. */
const UNSURE: readonly string[] = ["offline", "unconfirmed", "unknown", "internal_error"];

/** After a press that failed with `code`. The day's limit says nothing of the last text, so what it came to stands. */
export function afterFailure(was: LinkSends, code: string): LinkSends {
  if (code === "rate_limited") return { ...was, wrong: true };
  if (UNSURE.includes(code)) return { ...was, wrong: true, unsure: true };
  return { wrong: true, notSent: true, unsure: false };
}
