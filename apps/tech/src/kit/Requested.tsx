// The items the technician asked ops for, until ops send them or decline (docs/decisions/0378-tools-and-kits.md), and
// the way to take the request back, with Undo.

import { SectionHead } from "@maneman/ui/SectionHead";
import { Button } from "@maneman/ui/Button";
import { say, type Undo } from "@maneman/ui/say";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { skusFor, skusOf } from "@maneman/web-kit/figures";
import { indiaDate } from "@maneman/web-kit/dates";
import { useState } from "react";
import { api, type Kit } from "../api.ts";
import { kit as kitCopy } from "../content.ts";
import { sayNow } from "../lang/index.ts";
import { clock, stamp } from "../lib/when.ts";
import { ItemName } from "./ItemName.tsx";
import { NotDone, type Problem } from "./NotDone.tsx";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./kit.module.css";

const copy = kitCopy.requested;

/** "Today, 10:40 am", or "5 Dec, 10:40 am". */
const askedAt = (at: string, today: string): string =>
  indiaDate(at) === today ? copy.today(clock(at)) : sayNow(stamp(at));

/**
 * Puts back the request taken back. One tried again may have landed the first time, and is refused then: it is put back
 * where the request open now is that same one. With no answer at all, it is tried again.
 */
const putBack =
  (id: string): Undo =>
  async () => {
    const answer = await api.restoreRequest(id);
    if (answer.ok) return null;
    if (answer.status === 409) return kitCopy.request.changed;
    const kit = await api.kit();
    if (kit.ok && kit.body.asked?.id === id) return null;
    return kit.ok && answer.status === 404 ? kitCopy.request.changed : { words: kitCopy.notDone, undo: putBack(id) };
  };

export function Requested(props: {
  readonly asked: NonNullable<Kit["asked"]>;
  readonly today: string;
  readonly offline: boolean;
  /** The kit without it; with what to say, where ops had settled it first. */
  readonly onCancelled: (kit: Kit, words?: string) => void;
}) {
  const { asked, offline } = props;
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, once] = useOneAtATime();
  const cancel = () =>
    once(async () => {
      const answer = await api.cancelRequest(asked.id);
      if (answer.ok) {
        props.onCancelled(answer.body);
        say({ words: copy.cancelled, undo: putBack(asked.id) });
        return;
      }
      const kit = answer.status === 409 ? await api.kit() : null;
      if (kit?.ok === true) props.onCancelled(kit.body, kitCopy.request.changed);
      else setProblem({ words: kitCopy.notDone, requestId: answer.requestId });
    });
  return (
    <section className={styles.section} aria-labelledby="kit-requested">
      <SectionHead ruled id="kit-requested" size="card" title={copy.title} end={askedAt(asked.asked_at, props.today)} />
      <ul className={styles.rows}>
        {asked.items.map((item) => (
          <li key={item.code} className={styles.row}>
            <div>
              <p className={typeLook("secondary", classes(strong, styles.name))}>
                <ItemName name={item.name} />
              </p>
              <p className={typeLook("secondary", styles.note)}>{sayNow(skusOf(skusFor(item.quantity, item), item))}</p>
            </div>
            <p className={typeLook("secondary", classes(strong, styles.amount))}>{copy.withOps}</p>
          </li>
        ))}
      </ul>
      <NotDone problem={problem} />
      <Button
        variant="secondary"
        size="small"
        inRow
        className={styles.rest}
        busy={busy}
        disabled={offline}
        onClick={() => void cancel()}
      >
        {offline ? kitCopy.needsSignal : copy.cancel}
      </Button>
    </section>
  );
}
