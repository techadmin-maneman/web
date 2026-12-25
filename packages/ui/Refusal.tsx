// A refusal, said where it happened. One because what ops acted on had changed or gone since the page opened
// (content/common.ts's `changed`) has the page read again in place, so the latest is on screen rather than a request
// to reload it.

import { InlineMessage } from "./InlineMessage.tsx";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { boxError, errorText, formError, type Failure } from "@maneman/web-kit/refusal";
import { useEffect, useId, type ReactNode } from "react";
import { isChanged } from "./words.ts";
import { useRefreshPage } from "./refresh.ts";
import form from "./forms.module.css";

/** Reads the page again when the refusal shown, if any, is one `changed` named. */
export function useRereadOnChange(said: string | null): void {
  const refresh = useRefreshPage();
  useEffect(() => {
    if (said !== null && isChanged(said)) refresh(said);
  }, [refresh, said]);
}

export function Refusal({
  said,
  className,
  inline = false,
  children,
}: {
  readonly said: string;
  readonly className?: string | undefined;
  /** Inside a row, beside its actions. */
  readonly inline?: boolean;
  /** What follows the words: a link to where the refusal is settled, say. */
  readonly children?: ReactNode;
}) {
  useRereadOnChange(said);
  return (
    <InlineMessage tone="error" className={className} inline={inline}>
      {said}
      {children}
    </InlineMessage>
  );
}

/** The first box marked wrong in the smallest part of the page that holds one and this line, a <form> or not. */
function markedNear(line: Element | null): Element | null {
  const part = line?.parentElement ?? null;
  return part === null ? null : (part.querySelector("[aria-invalid]") ?? markedNear(part));
}

/**
 * A form's refusal: said here, but for one that names a box among `boxes`, which that box's Field says. That one is
 * still told to a screen reader once, as the press it answers sent it, since a Field's own words are read only when
 * the box is reached, and a box's refusal that `changed` named reads the page again as one said here does. Either is
 * brought into view, as a long form's box may be far above the button pressed.
 */
export function FormRefusal(props: {
  readonly errors: Readonly<Record<string, string | undefined>>;
  readonly failure: Failure | null;
  readonly boxes: readonly string[];
  readonly className?: string;
}) {
  const { errors, failure, boxes } = props;
  const id = useId();
  const first = failure === null ? null : errorText(errors, failure);
  const atBox = failure !== null && formError(errors, failure, boxes) === null;
  // Every box's own, in the order they stand.
  const each = atBox ? boxes.flatMap((box) => boxError(errors, failure, box) ?? []) : [];
  const said = each.length > 1 ? [...new Set(each)].join(" ") : first;
  useRereadOnChange(said);
  useEffect(() => {
    if (failure === null) return;
    const line = document.getElementById(id);
    const box = atBox ? markedNear(line) : null;
    (box ?? line)?.scrollIntoView({ block: "nearest" });
  }, [atBox, failure, id]);
  if (said === null) return null;
  if (!atBox) {
    return (
      <InlineMessage tone="error" className={props.className} id={id}>
        {said}
      </InlineMessage>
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

/** The line a refused write leaves beneath its form, but for a refusal its `boxes` say on their own Fields. */
export function Refused(props: {
  readonly failed: Failure | null;
  readonly errors: Readonly<Record<string, string>>;
  readonly boxes?: readonly string[];
}) {
  return <FormRefusal className={form.error} errors={props.errors} failure={props.failed} boxes={props.boxes ?? []} />;
}
