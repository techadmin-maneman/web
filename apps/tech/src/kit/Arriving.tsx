// The top-ups on their way to the kit (docs/decisions/0164-the-kit-screen.md; docs/prompts/tech-redesign.md, "Kit"):
// a consumable received once in hand; a hair system's pieces scanned one by one, received once the last is in, or
// with the rest reported missing, which is asked first, or still to come (docs/decisions/0258-the-technician-design-pass.md).

import { GLYPHS } from "@maneman/brand/icons";
import { inSkus } from "@maneman/web-kit/figures";
import { indiaDate } from "@maneman/web-kit/dates";
import { Button } from "@maneman/ui/Button";
import { Card } from "@maneman/ui/Card";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Field, TextInput } from "@maneman/ui/Field";
import { Icon } from "@maneman/ui/Icon";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { ProgressLine } from "@maneman/ui/Progress";
import { QrCamera } from "@maneman/ui/QrCamera";
import { scanned as labelOf } from "@maneman/ui/scanned";
import { SectionHead } from "@maneman/ui/SectionHead";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { plainDate } from "@maneman/web-kit/plain-date";
import { useState, type ReactNode } from "react";
import { api, type Kit } from "../api.ts";
import { kit as copy, steps } from "../content.ts";
import { Lines } from "./Lines.tsx";
import { inQuestion, NotDone, type Problem } from "../frame/NotDone.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./kit.module.css";
import { sayKnown, theirs } from "../lang/index.ts";

type Coming = Kit["coming"][number];
/** Where a receive that did not go through is said: beneath the top-up, or in its question. */
type Says = (problem: Problem | null) => void;

/** A hair system's name split where its details begin: "Mane Man Essential", "10 × 8 in · #1B · 20% grey". */
function nameParts(name: string): readonly [string, string | null] {
  const at = name.indexOf(" · ");
  return at === -1 ? [name, null] : [name.slice(0, at), name.slice(at + " · ".length)];
}

/**
 * A receive that did not go through: what to say; or, where the top-up was settled already (received or sent back
 * elsewhere), the kit read again so it leaves the list, and Kit says why it went.
 */
async function refused(
  answer: { readonly status: number; readonly requestId: string | null },
  say: (problem: Problem) => void,
  onSettled: (kit: Kit) => void,
): Promise<void> {
  if (answer.status !== 409) {
    say({ words: copy.notDone, requestId: answer.requestId });
    return;
  }
  const fresh = await api.kit();
  if (fresh.ok) onSettled(fresh.body);
  else say({ words: copy.coming.settled, requestId: answer.requestId });
}

/** The day a top-up was sent, as the kit says it. */
const sentOn = (topUp: Coming): string => plainDate(indiaDate(topUp.sent_at));

/** Its row's name, which describes its buttons: several on their way have the same ones. */
const nameOf = (topUp: Coming): string => `kit-coming-${topUp.id}`;

/** What a top-up is and how much of it, a hair system's details beneath; and its day, where the head does not say it. */
function TopUpRow({ topUp, dated }: { readonly topUp: Coming; readonly dated: boolean }) {
  const [name, details] = topUp.units.length > 0 ? nameParts(topUp.name) : [topUp.name, null];
  const under = [...(details === null ? [] : [details]), ...(dated ? [copy.coming.sent(sentOn(topUp))] : [])];
  return (
    <ListRows>
      <ListRow
        wrap
        title={
          <span id={nameOf(topUp)}>{copy.coming.line(theirs(sayKnown(name)), inSkus(topUp.quantity, topUp))}</span>
        }
        meta={under.length > 0 ? <Lines of={under} /> : undefined}
      />
    </ListRows>
  );
}

/** The back camera reading labels one after another; and, for a label it can't read, a box to type it in. */
function Scanner({ onScan }: { readonly onScan: (label: string) => void }) {
  // Each label read opens the camera afresh for the next.
  const [round, setRound] = useState(0);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const add = () => {
    if (labelOf(typed) === "") return;
    onScan(labelOf(typed));
    setTyped("");
  };
  return (
    <div className={styles.scanner}>
      <QrCamera
        key={round}
        words={steps.piece.camera}
        onRead={(text) => {
          onScan(labelOf(text));
          setRound(round + 1);
        }}
      />
      {typing ? (
        <div className={styles.typed}>
          <Field label={copy.scan.label}>
            {(control) => (
              <TextInput
                {...control}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                value={typed}
                onChange={(event) => {
                  setTyped(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  add();
                }}
              />
            )}
          </Field>
          <Button variant="secondary" size="action" disabled={labelOf(typed) === ""} onClick={add}>
            {copy.scan.add}
          </Button>
        </div>
      ) : (
        <Button
          variant="secondary"
          size="small"
          inRow
          onClick={() => {
            setTyping(true);
          }}
        >
          {copy.scan.type}
        </Button>
      )}
    </div>
  );
}

/** The question before pieces are reported missing, which tells ops; what stopped it is said in it. */
function SureMissing(props: {
  readonly count: number;
  readonly onYes: (say: Says) => Promise<void>;
  readonly onNo: () => void;
}) {
  const [problem, setProblem] = useState<Problem | null>(null);
  return (
    <ConfirmSheet
      act="stock.missing"
      title={copy.coming.sureMissing(props.count)}
      yes={copy.coming.reportMissing}
      no={copy.tools.cancel}
      onYes={() => {
        setProblem(null);
        return props.onYes(setProblem);
      }}
      onNo={props.onNo}
      {...inQuestion(problem)}
    />
  );
}

/** A hair system's two actions: Scan, or Receive once every piece is in; and Report missing for the rest. */
function PieceActions(props: {
  readonly nameId: string;
  readonly allIn: boolean;
  readonly offline: boolean;
  readonly busy: boolean;
  readonly scanning: boolean;
  readonly onScan: () => void;
  readonly onReceive: () => void;
  /** How many pieces may be reported missing: none before one is scanned. */
  readonly unscanned: number;
  readonly onMissing: (say: Says) => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const { offline, busy } = props;
  return (
    <div className={styles.buttons}>
      {props.allIn ? (
        <Button
          variant="primary"
          size="action"
          className={styles.pair}
          inPair
          aria-describedby={props.nameId}
          busy={busy}
          disabled={offline}
          onClick={props.onReceive}
        >
          {copy.coming.receive}
        </Button>
      ) : (
        <Button
          variant="primary"
          size="action"
          className={styles.pair}
          aria-describedby={props.nameId}
          aria-pressed={props.scanning}
          disabled={offline || busy}
          onClick={props.onScan}
        >
          {!props.scanning && <Icon d={GLYPHS.scan} size="md" />}
          <span>{props.scanning ? copy.scan.stop : copy.scan.camera}</span>
        </Button>
      )}
      <Button
        variant="secondary"
        size="action"
        className={styles.pair}
        inPair
        aria-describedby={props.nameId}
        settling={busy}
        disabled={offline || props.unscanned === 0}
        onClick={() => {
          setAsking(true);
        }}
      >
        {copy.coming.reportMissing}
      </Button>
      {asking && (
        <SureMissing
          count={props.unscanned}
          onYes={props.onMissing}
          onNo={() => {
            setAsking(false);
          }}
        />
      )}
    </div>
  );
}

/** A hair system on its way, its pieces scanned in: received once the last is, or with the rest missing or to come. */
function Pieces(props: {
  readonly topUp: Coming;
  readonly head: ReactNode;
  readonly dated: boolean;
  readonly offline: boolean;
  readonly onKit: (kit: Kit) => void;
  /** A top-up settled elsewhere: the kit read again, which Kit says. */
  readonly onSettled: (kit: Kit) => void;
}) {
  const { topUp, offline } = props;
  const [taken, setScanned] = useState<readonly string[]>([]);
  // Only the pieces still on this top-up: one received with the rest to come is no longer on it.
  const scanned = taken.filter((label) => topUp.units.includes(label));
  const [camera, setScanning] = useState(false);
  // With no network nothing can be received, so the camera is shut until there is one.
  const scanning = camera && !offline;
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, once] = useOneAtATime();
  const pressed = usePressed(busy);
  const unscanned = topUp.units.length - scanned.length;
  const someIn = scanned.length > 0 && unscanned > 0;
  // Null receives the whole top-up unscanned, its labels lost or unreadable.
  const receive = (labels: readonly string[] | null, rest: "on_its_way" | "missing", say: Says = setProblem) =>
    once(async () => {
      const answer = await api.receiveTopUp(topUp.id, labels, rest);
      if (answer.ok) props.onKit(answer.body);
      else await refused(answer, say, props.onSettled);
    });
  // Every piece scanned: Receive, which the last scan tried and which a failure leaves to try again.
  const allIn = topUp.units.length > 0 && unscanned === 0;
  const add = (label: string) => {
    if (!topUp.units.includes(label)) {
      setProblem({ words: copy.coming.notOnIt, requestId: null });
      return;
    }
    setProblem(null);
    if (scanned.includes(label)) return;
    const now = [...scanned, label];
    setScanned(now);
    // The last piece in: the top-up is received whole.
    if (now.length === topUp.units.length) {
      setScanning(false);
      void receive(now, "on_its_way");
    }
  };
  return (
    <Card>
      {props.head}
      <TopUpRow topUp={topUp} dated={props.dated} />
      <div className={styles.progress}>
        <ProgressLine className={styles.track} value={scanned.length / topUp.units.length} />
        <span className={typeLook("secondary", styles.count)}>
          {copy.coming.scanned(scanned.length, topUp.units.length)}
        </span>
      </div>
      {scanning && <Scanner onScan={add} />}
      <NotDone problem={problem} />
      <PieceActions
        nameId={nameOf(topUp)}
        allIn={allIn}
        offline={offline}
        busy={busy}
        scanning={scanning}
        onScan={() => {
          setScanning(!scanning);
        }}
        onReceive={() => void receive(scanned, "on_its_way")}
        unscanned={someIn ? unscanned : 0}
        onMissing={(say) => receive(scanned, "missing", say)}
      />
      {/* Before any piece is scanned the whole top-up may be received; after, only those scanned. */}
      {unscanned > 0 && (
        <Button
          variant="secondary"
          className={styles.rest}
          aria-describedby={nameOf(topUp)}
          {...pressed("rest", () => receive(someIn ? scanned : null, "on_its_way"), offline)}
        >
          {someIn ? copy.coming.restToCome(scanned.length) : copy.coming.receiveAll}
        </Button>
      )}
    </Card>
  );
}

/** A consumable on its way: received whole, once in hand. */
function Stock(props: {
  readonly topUp: Coming;
  readonly head: ReactNode;
  readonly dated: boolean;
  readonly offline: boolean;
  readonly onKit: (kit: Kit) => void;
  /** A top-up settled elsewhere: the kit read again, which Kit says. */
  readonly onSettled: (kit: Kit) => void;
}) {
  const { topUp, offline } = props;
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, once] = useOneAtATime();
  const receive = () =>
    once(async () => {
      const answer = await api.receiveTopUp(topUp.id, null, "on_its_way");
      if (answer.ok) props.onKit(answer.body);
      else await refused(answer, setProblem, props.onSettled);
    });
  return (
    <Card>
      {props.head}
      <TopUpRow topUp={topUp} dated={props.dated} />
      <NotDone problem={problem} />
      <div className={styles.buttons}>
        <Button
          variant="primary"
          size="action"
          className={styles.pair}
          aria-describedby={nameOf(topUp)}
          busy={busy}
          disabled={offline}
          onClick={() => void receive()}
        >
          {copy.coming.receive}
        </Button>
      </div>
    </Card>
  );
}

export function Arriving(props: {
  readonly kit: Kit;
  readonly offline: boolean;
  readonly onKit: (kit: Kit) => void;
  readonly onSettled: (kit: Kit) => void;
}) {
  const { coming } = props.kit;
  const [first] = coming;
  if (first === undefined) return null;
  // Sent the same day, the day is said once, by the head; otherwise beside each.
  const oneDay = coming.every((topUp) => sentOn(topUp) === sentOn(first));
  const head = (
    <SectionHead
      stands="plain"
      id="kit-coming"
      title={copy.coming.title}
      end={oneDay ? copy.coming.sent(sentOn(first)) : undefined}
    />
  );
  return (
    <section className={styles.several} aria-labelledby="kit-coming">
      {coming.map((topUp) => {
        const Drawn = topUp.units.length > 0 ? Pieces : Stock;
        return (
          <Drawn
            key={topUp.id}
            topUp={topUp}
            head={topUp === first && head}
            dated={!oneDay}
            offline={props.offline}
            onKit={props.onKit}
            onSettled={props.onSettled}
          />
        );
      })}
    </section>
  );
}
