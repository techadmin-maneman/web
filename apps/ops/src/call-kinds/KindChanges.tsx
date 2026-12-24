// What changed in a kind of call, a section a part: read before it is approved (./ApproveKind.tsx), and what somebody
// else put there first, before a change is saved over it (./EditKind.tsx).

import form from "@maneman/ui/forms.module.css";
import { Fragment } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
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

/** What somebody else changed since the kind was read: a text whole, to be put with one's own, and of a list its lines. */
export function Theirs({ first, since, now }: { first: CameFirst | null; since: Shape; now: Kind }) {
  if (first?.what !== "changed" && first?.what !== "approved") return null;
  const parts = [...new Set(changesIn(first).map(({ part }) => part))];
  return parts.map((part) => (
    <PartRead
      key={part}
      title={copy.first.theirs(whoDid(first.by), part)}
      part={part}
      before={isText(part) ? null : since}
      now={newestShape(now)}
      files={now.files}
    />
  ));
}
