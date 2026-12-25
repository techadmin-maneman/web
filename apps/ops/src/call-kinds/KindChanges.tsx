// What changed in a kind of call, a section a part: read before it is approved (./ApproveKind.tsx), and what somebody
// else put there first, before a change is saved over it (./EditKind.tsx).

import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { Fragment } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { isOnCalls } from "./agent-state.ts";
import { changesIn, newestShape, type CameFirst } from "./came-first.ts";
import { isText, linesToRead, type Compared, type Part } from "./changed-lines.ts";
import type { Kind, Shape } from "./kinds-api.ts";
import type { Mark } from "./marks.ts";
import { whoDid } from "./sending.ts";
import styles from "./kind-changes.module.css";

function Marks({ marks }: { marks: readonly Mark[] }) {
  return marks.map(({ how, words }, at) => {
    if (how === "gone") return <del key={at}>{words}</del>;
    return <Fragment key={at}>{how === "new" ? <ins>{words}</ins> : words}</Fragment>;
  });
}

/** A part held beside what it was; the whole of it where there is no version `before`. */
interface PartProps extends Compared {
  readonly title: string;
  readonly part: Part;
}

/** What is read of a part with nothing in it. */
function noneOf(part: Part): string {
  if (isText(part)) return copy.notWritten;
  return part === "told" ? copy.told.none : copy.finds.none;
}

export function PartRead({ title, part, ...compared }: PartProps) {
  const lines = linesToRead(part, compared);
  return (
    <section className={form.group}>
      <h3 className={typeLook("card", form.ruleTitle)}>{title}</h3>
      {lines.length === 0 ? (
        <p className={typeLook("secondary", styles.none)}>{noneOf(part)}</p>
      ) : (
        lines.map((marks, at) => (
          <p key={at} className={typeLook("body", styles.marked)} lang={part === "opening_hi" ? "hi" : undefined}>
            <Marks marks={marks} />
          </p>
        ))
      )}
    </section>
  );
}

interface TheirsProps {
  readonly first: CameFirst | null;
  readonly since: Shape;
  readonly now: Kind;
  readonly own?: readonly Part[];
}

/**
 * What stands since the kind was read, by whoever changed it, or as approved where a draft was let go: a text whole,
 * to be put with one's own, and of a list its lines, marked where somebody changed them. The parts of one's `own` drawer
 * come first.
 */
export function Theirs({ first, since, now, own = [] }: TheirsProps) {
  if (first === null) return null;
  const isTheirs = "by" in first;
  const titleOf = (part: Part) =>
    isTheirs ? copy.first.theirs(whoDid(first.by), part) : copy.first.stands(part, isOnCalls(now));
  const changed = [...new Set(changesIn(first).map(({ part }) => part))];
  const isOwn = (part: Part) => own.includes(part);
  const parts = [...changed.filter(isOwn), ...changed.filter((part) => !isOwn(part))];
  return parts.map((part) => (
    <PartRead
      key={part}
      title={titleOf(part)}
      part={part}
      before={isTheirs && !isText(part) ? since : null}
      now={newestShape(now)}
      files={now.files}
    />
  ));
}
