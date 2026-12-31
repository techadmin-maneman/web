// The one question, asked before money, stock, a message to someone or what cannot be put back. Its act is named in full
// on its button, No is at the left, and it opens on No. A press begun before it opened, or within half a second after,
// answers nothing (./useRead.ts): a second tap on what asked lands where an answer has come to stand. Escape, Back and
// the cross say No too; a tap outside says nothing.
//
//   <ConfirmSheet yes="Refund Rs. 2,000" body={copy.days} onYes={refund} onNo={close} />
//
// `onYes` may give a promise. The question then waits for it, its act busy and no way out of it, and stays with the
// words of a refusal above its buttons; its caller takes it away once it is done.
//
// In the apps it is a sheet. An app that asks elsewhere says where in QuestionPlace (./question-place.ts): the console, in its right drawer
// (./QuestionDrawer.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import type { Act } from "./asks.ts";
import { Button } from "./Button.tsx";
import { Field, TextInput } from "./Field.tsx";
import { DrawerChanged } from "./hold-open.ts";
import { Icon } from "./Icon.tsx";
import { QuestionPlace, type PlacedQuestion } from "./question-place.ts";
import { Refusal } from "./Refusal.tsx";
import { Sheet, SheetPanel } from "./Sheet.tsx";
import { questionPlaced } from "./undo-out.ts";
import { strong, typeLook } from "./type.ts";
import { useOneAtATime } from "./useOneAtATime.ts";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { deleting, DISMISS } from "./words.ts";
import styles from "./confirm-sheet.module.css";

/** What a value is now, and what it would be. */
export interface Change {
  readonly now: string;
  readonly next: string;
}

export interface QuestionProps {
  /** Which act this asks of (./asks.ts); none for one asked before typed words are lost. */
  readonly act?: Act | undefined;
  /** The act and its object: "Refund Rs. 2,000". */
  readonly yes: string;
  /** The act with a question mark, where none is given. */
  readonly title?: string | undefined;
  readonly body?: ReactNode;
  readonly change?: readonly Change[] | undefined;
  readonly children?: ReactNode;
  readonly no?: string | undefined;
  /** A word to type first, for what reaches everyone. */
  readonly typed?: string | undefined;
  /** Danger for what cannot be put back. */
  readonly tone?: "plain" | "danger" | undefined;
  /** Its act's words while it is on its way; its own where none are given. */
  readonly sending?: string | undefined;
  /** Null once done, or why it was refused. One that gives nothing back is over as it is pressed. */
  readonly onYes: (() => Promise<string | null>) | (() => void);
  readonly onNo: () => void;
  /** Its act's press, where a box among `children` must be filled first (./useMissing.ts). */
  readonly press?: ((act: () => void) => (event: SyntheticEvent) => void) | undefined;
  /** Where its caller sends it instead: whether it is on its way, why it was refused, and whether there is anything to send. */
  readonly busy?: boolean | undefined;
  readonly refused?: string | null | undefined;
  /** What follows a refusal's words: a link to where it is settled. */
  readonly settle?: ReactNode;
  readonly ready?: boolean | undefined;
  /** Yes only leaves, as No always does, so an Undo on its way does not hold it. */
  readonly leaves?: boolean;
  /** In the console, a step of the drawer already open, with Back, for a question as long as a page. */
  readonly step?: boolean;
  /** In a sheet, where it is a further step of one: a phone's Back goes to the step before, and is not No. */
  readonly onBack?: (() => void) | undefined;
}

/** More lines than a button of a pair may take before the two stand one under the other. */
const LINES_MOST = 2.5;

const linesOf = (button: Element): number => {
  const { paddingTop, paddingBottom, lineHeight } = getComputedStyle(button);
  return (button.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)) / parseFloat(lineHeight);
};

/** Side by side, or one under the other where either's words would take more than two lines. */
function usePair() {
  const row = useRef<HTMLDivElement>(null);
  const measure = () => {
    const at = row.current;
    if (at === null) return;
    delete at.dataset.stacked;
    if ([...at.querySelectorAll("button")].some((each) => linesOf(each) > LINES_MOST)) at.dataset.stacked = "";
  };
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
    };
  }, []);
  return row;
}

function InSheet({ title, words, answers, safe, held, onNo, onBack }: PlacedQuestion) {
  const titleId = useId();
  const row = usePair();
  // After the sheet has opened, which takes the keyboard itself.
  useLayoutEffect(() => {
    safe.current?.focus();
  }, [safe]);
  return (
    <Sheet labelledBy={titleId} says={title} held={held} outsideTapCloses={false} onBack={onBack} onCancel={onNo}>
      <SheetPanel>
        <h2 className={typeLook("section", styles.title)} id={titleId}>
          {title}
        </h2>
        {words}
        <div ref={row} className={styles.answers} data-panel-foot="">
          {answers("action")}
        </div>
      </SheetPanel>
    </Sheet>
  );
}

const Changes = ({ change }: { readonly change: readonly Change[] }) =>
  change.map(({ now, next }) => (
    <p key={`${now} ${next}`} className={typeLook("body", styles.change)}>
      <span className={styles.now}>{now}</span>
      <Icon d={ACTION_ICONS.arrowRight} size="sm" />
      <VisuallyHidden> → </VisuallyHidden>
      <span className={strong}>{next}</span>
    </p>
  ));

const toNobody = () => undefined;

/**
 * What stands between the title and the two answers: a refusal last, above them, brought into view as it comes. What
 * its caller has filled in here is the question's own, so its drawer is not told of it, and it cannot change while it
 * is sent.
 */
function Words(props: {
  readonly held: boolean;
  readonly body: ReactNode;
  readonly change: readonly Change[];
  readonly children: ReactNode;
  readonly field: ReactNode;
  readonly said: string | null;
  readonly settle: ReactNode;
}) {
  const inSheet = useContext(QuestionPlace) === null;
  const { body, said } = props;
  const words = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (said !== null) words.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [said]);
  return (
    <div ref={words} className={styles.words}>
      {isSomething(body) && <div className={typeLook(inSheet ? "body" : "secondary", styles.body)}>{body}</div>}
      <Changes change={props.change} />
      {isSomething(props.children) && (
        <DrawerChanged value={toNobody}>
          <div data-given="" inert={props.held}>
            {props.children}
          </div>
        </DrawerChanged>
      )}
      {props.field}
      {said !== null && <Refusal said={said}>{props.settle}</Refusal>}
    </div>
  );
}

/** Whether the word asked for is typed, its box, and what marks the box where it is not. */
function useTyped(word: string | undefined) {
  const [text, setText] = useState("");
  const [isWrong, setIsWrong] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const matches = word === undefined || text.trim().toLowerCase() === word.toLowerCase();
  const mark = () => {
    setIsWrong(true);
    box.current?.focus();
  };
  const field = word !== undefined && (
    <Field label={deleting.typeToConfirm(word)} className={styles.typed}>
      {(control) => (
        <TextInput
          {...control}
          ref={box}
          width="figure"
          autoComplete="off"
          aria-invalid={isWrong && !matches ? true : undefined}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={(event) => {
            // The form it may stand in is not what is being answered.
            if (event.key === "Enter") event.preventDefault();
          }}
        />
      )}
    </Field>
  );
  return { matches, mark, field };
}

let asked = 0;
/** Which question this is of all asked, in the order they were. */
const nextAsked = () => (asked += 1);

type AnswerSize = Parameters<PlacedQuestion["answers"]>[0];

/** In a sheet the two halve the row; at a drawer's foot each is as wide as the longer of its words. */
const share = (size: AnswerSize) => ({ size, inPair: size === "action" });

const isSomething = (part: ReactNode) => part !== undefined && part !== null && part !== false;

export function ConfirmSheet({
  yes,
  title = `${yes}?`,
  body,
  change = [],
  children,
  no = DISMISS.cancel,
  typed,
  tone = "plain",
  sending,
  onYes,
  onNo,
  press,
  busy = false,
  refused = null,
  settle,
  ready = true,
  leaves = false,
  step = false,
  onBack,
}: QuestionProps) {
  const Place = useContext(QuestionPlace) ?? InSheet;
  const [nth] = useState(nextAsked);
  useLayoutEffect(questionPlaced, []);
  const leaving = leaves ? { "data-leaves": "" } : {};
  const safe = useRef<HTMLButtonElement>(null);
  const [isGoing, once] = useOneAtATime();
  const [refusal, setRefusal] = useState<string | null>(null);
  const word = useTyped(typed);
  const held = busy || isGoing;
  const said = refusal ?? refused;

  const act = () => {
    if (!word.matches) {
      word.mark();
      return;
    }
    void once(async () => {
      setRefusal(null);
      const answer: unknown = onYes();
      const why: unknown = answer instanceof Promise ? await answer : null;
      if (typeof why === "string") setRefusal(why);
    });
  };

  const hasWords = [body, children].some(isSomething) || change.length > 0 || typed !== undefined || said !== null;
  const words = hasWords ? (
    <Words held={held} body={body} change={change} field={word.field} said={said} settle={settle}>
      {children}
    </Words>
  ) : null;

  return (
    <Place
      nth={nth}
      title={title}
      words={words}
      safe={safe}
      held={held}
      step={step}
      onNo={onNo}
      onBack={onBack}
      answers={(size) => (
        <>
          <Button ref={safe} variant="secondary" words data-leaves="" {...share(size)} settling={held} onClick={onNo}>
            {no}
          </Button>
          <Button
            variant={tone === "danger" ? "destructive" : "primary"}
            {...leaving}
            {...share(size)}
            busy={held}
            busyLabel={sending}
            disabled={!ready}
            onClick={press === undefined ? act : press(act)}
          >
            {yes}
          </Button>
        </>
      )}
    />
  );
}
