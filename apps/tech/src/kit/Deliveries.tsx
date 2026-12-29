// What ops sent (docs/decisions/0378-tools-and-kits.md): the technician's kit, or items, received in one go. Any line
// that did not come is marked first, or how many of it did.

import { Button } from "@maneman/ui/Button";
import { SectionHead } from "@maneman/ui/SectionHead";
import { Stepper } from "@maneman/ui/Stepper";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { indiaDate } from "@maneman/web-kit/dates";
import { amountOf } from "@maneman/web-kit/figures";
import { plainDate } from "@maneman/web-kit/plain-date";
import { useId, useState } from "react";
import { api, type Kit } from "../api.ts";
import { kit as kitCopy, steps } from "../content.ts";
import { sayKnown, sayNow, theirs } from "../lang/index.ts";
import { ItemName } from "./ItemName.tsx";
import { NotDone, type Problem } from "./NotDone.tsx";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./kit.module.css";

const copy = kitCopy.arriving;

type Delivery = Kit["deliveries"][number];
type Line = Delivery["lines"][number];

/** How many came of each line marked, by its transfer; a line not marked came whole. */
type Marks = Readonly<Record<string, number>>;

/** What a delivery's button says: all of it received, all but how many did not come, or none of it. */
function receiveLabel(lines: readonly Line[], marks: Marks): string {
  const marked = lines.filter((line) => marks[line.transfer_id] !== undefined);
  if (marked.length === lines.length && marked.every((line) => marks[line.transfer_id] === 0)) return copy.none;
  const missing = marked.reduce((sum, line) => sum + line.quantity - (marks[line.transfer_id] ?? 0), 0);
  return missing === 0 ? copy.receive(lines.length) : copy.receiveRest(missing);
}

/** One line: what was sent, and Not received, which leaves how many did come to say where more than one was sent. */
function SentLine(props: {
  readonly line: Line;
  readonly came: number | undefined;
  readonly onMark: (came: number | null) => void;
}) {
  const { line, came } = props;
  const nameId = useId();
  const name = sayKnown(line.name);
  return (
    <li className={styles.item}>
      <div className={styles.line}>
        <div className={styles.what}>
          <p className={typeLook("secondary", classes(strong, styles.name))} id={nameId}>
            <ItemName name={line.name} />
          </p>
          <p className={typeLook("secondary", styles.note)}>
            {line.label ?? sayNow(amountOf(line.quantity, line.sku))}
          </p>
        </div>
        <div className={styles.marks}>
          {came !== undefined && (
            <p className={typeLook("secondary", classes(strong, styles.out))}>
              {line.quantity > 1 ? copy.some(line.quantity - came) : copy.notReceived}
            </p>
          )}
          <Button
            variant="secondary"
            size="small"
            inRow
            aria-describedby={nameId}
            onClick={() => {
              props.onMark(came === undefined ? line.quantity - 1 : null);
            }}
          >
            {came === undefined ? copy.notReceived : copy.undo}
          </Button>
        </div>
      </div>
      {came !== undefined && line.quantity > 1 && (
        <div className={styles.beneath}>
          {/* The figure stays with the word before it. */}
          <p className={typeLook("secondary", styles.note)}>{copy.came(line.quantity).replace(/ (?=\d)/, "\u00a0")}</p>
          <Stepper
            value={came}
            max={line.quantity - 1}
            onChange={props.onMark}
            lessLabel={steps.consumables.less(theirs(name), 1, line.sku)}
            moreLabel={steps.consumables.more(theirs(name), 1, line.sku)}
            said={steps.consumables.count(theirs(name), came)}
          />
        </div>
      )}
    </li>
  );
}

export function DeliverySection(props: {
  readonly delivery: Delivery;
  readonly offline: boolean;
  readonly onReceived: (kit: Kit) => void;
}) {
  const { delivery, offline } = props;
  const [marks, setMarks] = useState<Marks>({});
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, once] = useOneAtATime();
  const headId = useId();
  const receive = () =>
    once(async () => {
      const missing = delivery.lines.flatMap(({ transfer_id, quantity }) => {
        const came = marks[transfer_id];
        return came === undefined ? [] : [{ transfer_id, quantity: quantity - came }];
      });
      const answer = await api.receiveDelivery(delivery.id, missing);
      if (answer.ok) props.onReceived(answer.body);
      else setProblem({ words: kitCopy.notDone, requestId: answer.requestId });
    });
  return (
    <section className={styles.section} aria-labelledby={headId}>
      <SectionHead
        ruled
        id={headId}
        size="card"
        title={copy.titles[delivery.kind]}
        end={kitCopy.coming.sent(plainDate(indiaDate(delivery.sent_at)))}
      />
      <ul className={styles.list}>
        {delivery.lines.map((line) => (
          <SentLine
            key={line.transfer_id}
            line={line}
            came={marks[line.transfer_id]}
            onMark={(came) => {
              const { [line.transfer_id]: _, ...others } = marks;
              setMarks(came === null ? others : { ...marks, [line.transfer_id]: came });
            }}
          />
        ))}
      </ul>
      <NotDone problem={problem} />
      <div className={styles.buttons}>
        <Button
          variant="primary"
          size="action"
          className={styles.pair}
          busy={busy}
          disabled={offline}
          onClick={() => void receive()}
        >
          {offline ? kitCopy.needsSignal : receiveLabel(delivery.lines, marks)}
        </Button>
      </div>
    </section>
  );
}
