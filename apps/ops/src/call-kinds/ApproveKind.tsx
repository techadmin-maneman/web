// The approval of a kind of call's draft: what it changes of what calls go by now, read before they go by it. Where
// somebody changed it meanwhile, nothing is approved: what they changed is marked first, to be read again.

import { typeLook } from "@maneman/ui/type";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Drawer } from "@maneman/ui/Drawer";
import { Refusal } from "@maneman/ui/Refusal";
import { Notice } from "@maneman/ui/Notice";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad, valueOfLoad, type Answered } from "@maneman/ui/useLoad";
import form from "@maneman/ui/forms.module.css";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { answersLost, changesBetween, missingFrom, type KindChange } from "@rules/policy/call-kinds.ts";
import { countedIn } from "@rules/policy/call-tries.ts";
import { useCallback, useEffect, useEffectEvent, useState, type RefObject } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { ApproveTries } from "./ApproveTries.tsx";
import { APPROVE_LOOK } from "./approve-look.ts";
import { cameFirst, isApprovedAsRead, newestShape, type CameFirst } from "./came-first.ts";
import type { Compared, Part } from "./changed-lines.ts";
import { FlowLinks } from "./FlowLinks.tsx";
import { useInSight } from "../lib/in-sight.ts";
import styles from "./kind-changes.module.css";
import { PartRead } from "./KindChanges.tsx";
import { retiredOf } from "./kind-files.ts";
import { FileLinks } from "./KindFiles.tsx";
import { kindsApi, type Kind, type Shape, type Tries } from "./kinds-api.ts";
import { saysFirstOverPage, sendOver, triesOver, wasMine, whoDid, type Tried } from "./sending.ts";

type Changed = Extract<CameFirst, { what: "changed" }>;

/** Each part of a kind, in the order its page has them. */
const PARTS: readonly Part[] = [
  ...(["opening_en", "opening_hi", "brief", "finds", "scorecard"] as const),
  ...(["never", "low_below", "told", "library", "voice", "model", "books", "worked", "team"] as const),
];
const partsOf = (changes: readonly KindChange[]): Part[] =>
  PARTS.filter((part) => changes.some((change) => change.part === part));

/** Whether the library files its newest version uses keep it back. */
export const isFilesHeld = (kind: Kind): boolean =>
  retiredOf(newestShape(kind), kind.files).length > 0 || kind.too_long !== null;
/** Whether something but a missing part keeps it back: a flow, or those files. */
const isHeld = (kind: Kind): boolean => kind.held_by.length > 0 || isFilesHeld(kind);

interface BlockedProps {
  readonly kind: Kind;
  readonly shape: Shape;
  readonly line: RefObject<HTMLSpanElement | null>;
  /** Whether it answers a press, and is told as it comes. */
  readonly isRefusal: boolean;
}

/** The library files that keep it back: retired, or too long together. */
export function FilesBlock({ kind: { files, too_long: long }, shape, line, isRefusal }: BlockedProps) {
  const role = isRefusal ? "alert" : undefined;
  const retired = retiredOf(shape, files);
  if (retired.length > 0) {
    return (
      <Notice tone="bad">
        <span ref={line} role={role}>
          <FileLinks files={retired} />
          {copy.approve.files(retired.length)}
        </span>
      </Notice>
    );
  }
  if (long === null) return null;
  return (
    <Notice tone="bad">
      <span ref={line} role={role}>
        {copy.approve.tooLong(long.pages)}
        <FileLinks files={[long.longest]} />.
      </span>
    </Notice>
  );
}

/** Why it cannot be approved as it stands; null where it can. */
function Blocked(props: BlockedProps) {
  const { kind, shape, line, isRefusal } = props;
  const role = isRefusal ? "alert" : undefined;
  const missing = missingFrom(shape);
  const [first] = missing;
  if (first !== undefined) {
    const { needed, missing: several } = copy.approve;
    return (
      <Notice tone="warning">
        <span ref={line} role={role}>
          {missing.length === 1
            ? copy.approve.missingOne(copy.toDo[first])
            : several(missing.map((part) => needed[part]))}
        </span>
      </Notice>
    );
  }
  if (kind.held_by.length === 0 || kind.live === null) return <FilesBlock {...props} />;
  const lost = answersLost(kind.live.shape, shape);
  const name = kind.live.shape.finds.find(({ key }) => key === lost[0]?.key)?.name ?? null;
  return (
    <Notice tone="bad">
      <span ref={line} role={role}>
        <FlowLinks flows={kind.held_by} />
        {copy.approve.held(kind.held_by.length, lost.length === 1 ? name : null)}
      </span>
    </Notice>
  );
}

/** What somebody changed while it was read, each part held beside what was read. */
function WhileReading({ first, since, ...rest }: { first: Changed; since: Shape } & Pick<Compared, "now" | "files">) {
  const today = todayInIndia(apiNow());
  const who = whoDid(first.by);
  return partsOf(first.changes).map((part) => (
    <PartRead
      key={part}
      title={first.by === null ? copy.parts[part] : copy.approve.changedBy(copy.parts[part], who, first.by.at, today)}
      part={part}
      before={since}
      {...rest}
    />
  ));
}

interface Props {
  /** As it was when this opened. */
  readonly kind: Kind;
  readonly onKind: (kind: Kind) => void;
  readonly onApproved: () => void;
  /** Rung first, as nobody has tried it, over the draft as it is read here. */
  readonly onTest: (read: Kind) => void;
  /** Closed with nothing of it left to approve here, and why. */
  readonly onGone: (why: string) => void;
  readonly onClose: () => void;
}

/** Approves the draft as it was read here; what somebody changed since is read here before the next press. */
function useApprove({ kind, onKind, onApproved, onGone }: Props, opened: Tried | null) {
  const [read, setRead] = useState(kind);
  const [late, setLate] = useState<{ first: Changed; since: Shape } | null>(null);
  /** Undefined until they are first read, and null while what they are now could not be: nothing is approved until it is. */
  const [tries, setTries] = useState<Tries | null>();
  /**
   * Goes on over the kind its test calls are of, `from` or a later one, with what came first told; null where that left
   * nothing to approve here.
   */
  const goOn = async (from: Kind, next: Answered<Tried>) => {
    const { kind: now, tries: its } = next.ok ? next.body : { kind: from, tries: null };
    if (now !== from) onKind(now);
    const first = cameFirst(read, now);
    if (first !== null && first.what !== "changed") {
      const isMine = first.what === "approved" && isApprovedAsRead(read, now) && (await wasMine(first.by));
      if (isMine) onApproved();
      else onGone(saysFirstOverPage(first, todayInIndia(apiNow())));
      return null;
    }
    setTries(its);
    if (first !== null) setLate({ first, since: newestShape(read) });
    if (now !== read) setRead(now);
    return { now, first, its };
  };
  const onOpened = useEffectEvent((next: Tried) => {
    if (tries === undefined) void goOn(kind, { ok: true, body: next });
  });
  useEffect(() => {
    if (opened !== null) onOpened(opened);
  }, [opened]);
  const readAgain = async () => {
    await goOn(read, await triesOver(read));
  };
  /** Whether a test call ended as it was read, which is to be read before the next press. */
  const [isEnded, setEnded] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const approve = () =>
    once(async () => {
      if (!tries) return;
      setRefusal(null);
      setEnded(false);
      const counted = countedIn(tries.callers);
      const sent = await sendOver(read, {
        write: () => kindsApi.approve(read.id, read.revision, counted),
        isIn: async (now) => isApprovedAsRead(read, now) && (await wasMine(now.live?.approved)),
        onKind,
      });
      if (sent.ok) {
        onApproved();
        return;
      }
      const from = sent.now ?? read;
      const on = await goOn(from, await triesOver(from));
      if (on?.first !== null) return;
      const isOneEnded = on.its !== null && countedIn(on.its.callers).join() !== counted.join();
      // What holds it, or is still missing, is said over its words, in the place of what was changed before this press.
      if (sent.now !== null && isHeld(on.now)) setLate(null);
      else if (sent.now !== null && isOneEnded) {
        setLate(null);
        setEnded(true);
      } else setRefusal(errorText(copy.changeErrors, sent.failure));
    });
  const isRefused = read !== kind;
  return {
    read,
    tries,
    readAgain,
    isEnded,
    late,
    refusal,
    busy,
    approve,
    isRefused,
    line: useInSight(isRefused ? read : null),
  };
}

/** What may be pressed, by how its tries stand: rung first where nobody tried it, and changed where one did worse. */
function Foot(
  props: Pick<Props, "onClose"> & {
    readonly onTest: () => void;
    readonly stands: Tries["stands"] | null;
    readonly isBlocked: boolean;
    readonly busy: boolean;
    readonly onApprove: () => void;
  },
) {
  const { stands, isBlocked, busy, onApprove, onTest, onClose } = props;
  const isKept = !isBlocked && stands === "worse";
  const isUntested = !isBlocked && stands === "not_tested";
  return (
    <>
      {/* "Keep changing" is the way out where it stands. */}
      {!isKept && <CancelButton disabled={busy} onClick={onClose} />}
      {!isBlocked && stands !== null && (
        <Button words variant={isKept || isUntested ? "secondary" : APPROVE_LOOK} busy={busy} onClick={onApprove}>
          {isKept || isUntested ? copy.approve.anyway : copy.approve.button}
        </Button>
      )}
      {(isKept || isUntested) && (
        <Button words={isUntested} variant="primary" disabled={busy} onClick={isKept ? onClose : onTest}>
          {isKept ? copy.approve.keep : copy.test.button}
        </Button>
      )}
    </>
  );
}

/** One drawer from its opening on. Its tries are read as it opens, as one may have ended since the page was. */
export function ApproveKind(props: Props) {
  const { kind } = props;
  const [loaded, retry] = useLoad(useCallback(() => triesOver(kind), [kind]));
  const { read, tries, readAgain, isEnded, late, refusal, busy, approve, isRefused, line } = useApprove(
    props,
    valueOfLoad(loaded),
  );
  const { live, draft } = read;
  if (draft === null) return null;
  const before = live?.shape ?? null;
  const changes = before === null ? [] : changesBetween(before, draft.shape);
  const isBlocked = missingFrom(draft.shape).length > 0 || isHeld(read);
  const today = todayInIndia(apiNow());
  const stands = tries?.stands ?? null;
  const isTested = stands === "as_good" || stands === "nothing_to_compare";
  const onTest = () => {
    props.onTest(read);
  };
  const foot = (
    <Foot {...{ stands, isBlocked, busy, onTest }} onApprove={() => void approve()} onClose={props.onClose} />
  );
  const frame = { title: copy.approve.title, sub: read.name, busy, foot, onClose: props.onClose };
  if (tries === undefined) {
    return (
      <Drawer {...frame}>
        {loaded.state === "failed" ? <PanelFailed onRetry={retry} requestId={loaded.requestId} /> : <PanelLoading />}
      </Drawer>
    );
  }
  return (
    <Drawer {...frame}>
      {late !== null && (
        <Notice tone="bad">
          <span ref={line} role="alert">
            {copy.first.whileReading(
              whoDid(late.first.by),
              late.first.changes.map(({ part }) => part),
              late.first.by?.at ?? null,
              today,
            )}
          </span>
        </Notice>
      )}
      {isEnded && (
        <Notice tone="warning">
          <span ref={line} role="alert">
            {copy.approve.endedSince}
          </span>
        </Notice>
      )}
      <Blocked kind={read} shape={draft.shape} line={line} isRefusal={isRefused && late === null} />
      {draft.set !== null && before !== null && (
        <p className={typeLook("secondary", styles.by)}>
          {copy.approve.by(changes.length, whoDid(draft.set), draft.set.at, today)}
        </p>
      )}
      {stands === "not_tested" && (
        <section className={form.group}>
          <h3 className={typeLook("card", form.ruleTitle)}>{copy.test.button}</h3>
          <p className={styles.tested}>
            <Badge tone="attention">{before === null ? copy.approve.neverTested : copy.approve.notTested}</Badge>
          </p>
        </section>
      )}
      {tries === null && <PanelFailed onRetry={() => void readAgain()} requestId={null} />}
      {tries !== null && (isTested || stands === "worse") && <ApproveTries tries={tries} />}
      {late !== null && <WhileReading {...late} now={draft.shape} files={read.files} />}
      {(before === null ? PARTS : partsOf(changes)).map((part) => (
        <PartRead
          key={part}
          title={copy.parts[part]}
          part={part}
          {...{ before, now: draft.shape, files: read.files }}
        />
      ))}
      {refusal !== null && <Refusal said={refusal} className={styles.refusal} />}
    </Drawer>
  );
}
