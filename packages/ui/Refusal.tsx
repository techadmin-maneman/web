// A refusal, said where it happened: in a form, a notice just above its buttons; beside its own row, a line. One because
// what ops acted on had changed or gone since the page opened (content/common.ts's `changed`) has the page read again in
// place, so the latest is on screen rather than a request to reload it. After one press on a row it is the message at
// the window's foot instead (./say.ts).

import { InlineMessage } from "./InlineMessage.tsx";
import { Notice } from "./Notice.tsx";
import { Toast } from "./Toast.tsx";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { boxError, errorText, formError, type Failure } from "@maneman/web-kit/refusal";
import { useEffect, useId, type ReactNode } from "react";
import { markedNear } from "./marked.ts";
import { isChanged, isUnconfirmed, SAID } from "./words.ts";
import { useLookAgain, useRefreshPage } from "./refresh.ts";
import form from "./forms.module.css";

/** Reads the page again when the refusal shown, if any, is one `changed` named. */
export function useRereadOnChange(said: string | null): void {
  const refresh = useRefreshPage();
  useEffect(() => {
    if (said !== null && isChanged(said)) refresh(said);
  }, [refresh, said]);
}

const NO_BOXES: readonly string[] = [];

export function Refusal({
  said,
  className,
  inline = false,
  children,
}: {
  readonly said: string;
  readonly className?: string | undefined;
  /** Beside its own row, as a line of it. */
  readonly inline?: boolean;
  /** What follows the words: a link to where the refusal is settled, say. */
  readonly children?: ReactNode;
}) {
  useRereadOnChange(said);
  if (inline) {
    return (
      <InlineMessage tone="error" className={className} inline>
        {said}
        {children}
      </InlineMessage>
    );
  }
  return (
    <Notice tone="bad" live className={className}>
      {said}
      {children}
    </Notice>
  );
}

/**
 * What one press outside a form was refused: the message at the window's foot, after the name of the row pressed, with
 * the way to send it again. One refused because its record had changed is not sent again unread: the page is read again,
 * as above, and the frame says it there, the row's name with it. One whose answer never came may have been done, so it
 * offers a look at the page as it now is, not a second go.
 */
export function RefusedPress({
  said,
  row,
  again,
}: {
  readonly said: string | null;
  /** The row pressed, where a page has many. */
  readonly row?: string | undefined;
  readonly again?: (() => void) | undefined;
}) {
  const refresh = useRefreshPage();
  const look = useLookAgain();
  const isOld = said !== null && isChanged(said);
  const isUnsure = said !== null && isUnconfirmed(said);
  const words = said === null || row === undefined ? said : `${row}: ${said}`;
  useEffect(() => {
    if (isOld && words !== null) refresh(words);
  }, [refresh, isOld, words]);
  // One whose record had changed is said by the frame, over the page as it is read again: not a second time here.
  if (words === null || isOld) return null;
  return (
    <Toast tone="failed" again={isUnsure ? look : again} as={isUnsure ? SAID.check : undefined}>
      {words}
    </Toast>
  );
}

/**
 * A form's refused write: said here, above its buttons, but for one that names a box among `boxes`, which that box's
 * Field says. That one is still told to a screen reader once, as the press it answers sent it, since a Field's own words
 * are read only when the box is reached, and a box's refusal that `changed` named reads the page again as one said here
 * does. Either is brought into view, as a long form's box may be far above the button pressed.
 */
export function Refused({
  failed,
  errors,
  boxes = NO_BOXES,
  className = form.error,
}: {
  readonly failed: Failure | null;
  readonly errors: Readonly<Record<string, string | undefined>>;
  readonly boxes?: readonly string[];
  readonly className?: string | undefined;
}) {
  const id = useId();
  const first = failed === null ? null : errorText(errors, failed);
  const atBox = failed !== null && formError(errors, failed, boxes) === null;
  // Every box's own, in the order they stand.
  const each = atBox ? boxes.flatMap((box) => boxError(errors, failed, box) ?? []) : [];
  const said = each.length > 1 ? [...new Set(each)].join(" ") : first;
  useRereadOnChange(said);
  useEffect(() => {
    if (failed === null) return;
    const line = document.getElementById(id);
    const box = atBox ? markedNear(line) : null;
    (box ?? line)?.scrollIntoView({ block: "nearest" });
  }, [atBox, failed, id]);
  if (said === null) return null;
  if (!atBox) {
    return (
      <Notice tone="bad" live className={className} id={id}>
        {said}
      </Notice>
    );
  }
  return (
    <VisuallyHidden>
      <span role="alert" id={id}>
        {said}
      </span>
    </VisuallyHidden>
  );
}
