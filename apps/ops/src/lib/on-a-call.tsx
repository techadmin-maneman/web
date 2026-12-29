// A visit booked or moved on a call: the words, which lead to the call on its client's Timeline, and when the call was.
// They are words alone where the Timeline has no such call yet, or the reader may not open the client.

import { TextLink } from "@maneman/ui/TextLink";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { typeLook } from "@maneman/ui/type";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { dayTime } from "@maneman/web-kit/plain-date";
import type { components } from "../api-schema.ts";
import { callPath } from "../clients/call-asked.ts";
import { onACall as copy } from "../content/on-a-call.ts";
import { mayFollow } from "../route.ts";
import { useMayCall } from "./access.ts";

type Marks = components["schemas"]["CallMarks"];

interface Props {
  readonly words: string;
  /** Its row's name, read out before the words of its link where another row says the same. */
  readonly row?: string;
  readonly mark: { readonly at: string; readonly call: string | null };
  /** Whose visit it is; null for a visit of nobody we have. */
  readonly personId: string | null;
}

function OnACall({ words, row, mark, personId }: Props) {
  const mayCall = useMayCall();
  const to = mark.call === null || personId === null ? null : callPath(personId, mark.call);
  return (
    <span>
      {to !== null && mayFollow(mayCall, to) ? (
        <TextLink inline tight to={to}>
          {row !== undefined && <VisuallyHidden>{`${row} · `}</VisuallyHidden>}
          {words}
        </TextLink>
      ) : (
        words
      )}
      {`, ${keptWhole(dayTime(mark.at))}`}
    </span>
  );
}

/** The rows of a visit's drawer that say which calls booked it and moved it to where it is; none for neither. */
export function callRowsOf({ booked, moved }: Marks, personId: string | null) {
  const on = (row: string, mark: Props["mark"]) => <OnACall words={copy.how} {...{ row, mark, personId }} />;
  return [
    ...(booked === null ? [] : [{ key: copy.rows.booked, value: on(copy.rows.booked, booked) }]),
    ...(moved === null
      ? []
      : [
          {
            key: copy.rows.moved,
            lines: true,
            value: (
              <>
                {on(copy.rows.moved, moved)}
                <span className={typeLook("secondary")}>{copy.was(dayTime(moved.was_start))}</span>
              </>
            ),
          },
        ]),
  ];
}

/** The same in one line, the move before the booking; nothing for neither. */
export function OnACallLine(props: {
  readonly marks: Marks;
  readonly personId: string;
  readonly className: string | undefined;
}) {
  const { booked, moved } = props.marks;
  const mark = moved ?? booked;
  if (mark === null) return null;
  return (
    <span className={typeLook("secondary", props.className)}>
      <OnACall words={moved === null ? copy.line.booked : copy.line.moved} mark={mark} personId={props.personId} />
    </span>
  );
}
