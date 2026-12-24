// What changed in a kind of call, a section a part: read before it is approved (./ApproveKind.tsx), and what somebody
// else put there first, before a change is saved over it (./EditKind.tsx).

import form from "@maneman/ui/forms.module.css";
import { Fragment } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { changesIn, type CameFirst } from "./came-first.ts";
import { isText, linesToRead, type Part } from "./changed-lines.ts";
import type { Shape } from "./kinds-api.ts";
import type { Mark } from "./marks.ts";
import { whoDid } from "./sending.ts";
import styles from "./kind-changes.module.css";

function Marks({ marks }: { marks: readonly Mark[] }) {
  return marks.map(({ how, words }, at) => {
    if (how === "gone") return <del key={at}>{words}</del>;
    return <Fragment key={at}>{how === "new" ? <ins>{words}</ins> : words}</Fragment>;
  });
}

interface PartProps {
  readonly title: string;
  readonly part: Part;
  /** What it is held beside; null to show the whole of it. */
  readonly before: Shape | null;
  readonly now: Shape;
}

/** What is read of a part with nothing in it. */
function noneOf(part: Part): string {
  if (isText(part)) return copy.notWritten;
  return part === "told" ? copy.told.none : copy.finds.none;
}

export function PartRead({ title, part, before, now }: PartProps) {
  const lines = linesToRead(part, before, now);
  return (
    <section className={form.group}>
      <h3 className={form.ruleTitle}>{title}</h3>
      {lines.length === 0 ? (
        <p className={styles.none}>{noneOf(part)}</p>
      ) : (
        lines.map((marks, at) => (
          <p key={at} className={styles.marked} lang={part === "opening_hi" ? "hi" : undefined}>
            <Marks marks={marks} />
          </p>
        ))
      )}
    </section>
  );
}

/**
 * What stands since the kind was read, by whoever changed it, or as on calls now where a draft was let go: a text whole,
 * to be put with one's own, and of a list its lines.
 */
export function Theirs({ first, since, now }: { first: CameFirst | null; since: Shape; now: Shape }) {
  if (first === null) return null;
  const titleOf = (part: Part) =>
    "by" in first ? copy.first.theirs(whoDid(first.by), part) : copy.first.onCalls(part);
  const parts = [...new Set(changesIn(first).map(({ part }) => part))];
  return parts.map((part) => (
    <PartRead key={part} title={titleOf(part)} part={part} before={isText(part) ? null : since} now={now} />
  ));
}
