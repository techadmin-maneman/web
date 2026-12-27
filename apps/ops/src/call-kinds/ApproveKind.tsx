// The approval of a kind of call's draft: what it changes of what calls go by now, read before they go by it. Where
// somebody changed it meanwhile, nothing is approved: what they changed is marked first, to be read again.

import { typeLook } from "@maneman/ui/type";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Drawer } from "@maneman/ui/Drawer";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Notice } from "@maneman/ui/Notice";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import form from "@maneman/ui/forms.module.css";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { answersLost, changesBetween, missingFrom, type KindChange } from "@rules/policy/call-kinds.ts";
import { countedIn } from "@rules/policy/call-tries.ts";
import { useCallback, useState, type RefObject } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { ApproveTries } from "./ApproveTries.tsx";
import { APPROVE_LOOK } from "./approve-look.ts";
import { isApprovedAsRead, newestShape, type CameFirst } from "./came-first.ts";
import type { Compared, Part } from "./changed-lines.ts";
import { FlowLinks } from "./FlowLinks.tsx";
import { useInSight } from "../lib/in-sight.ts";
import styles from "./kind-changes.module.css";
import { PartRead } from "./KindChanges.tsx";
import { retiredOf } from "./kind-files.ts";
import { FileLinks } from "./KindFiles.tsx";
import { kindsApi, type Kind, type Shape, type Tries } from "./kinds-api.ts";
import { saysFirstOverPage, sendOver, wasMine, whoDid } from "./sending.ts";

type Draft = NonNullable<Kind["draft"]>;
type Changed = Extract<CameFirst, { what: "changed" }>;

/** Each part of a kind, in the order its page has them. */
const PARTS: readonly Part[] = [
  ...(["opening_en", "opening_hi", "brief", "finds", "scorecard"] as const),
  ...(["never", "low_below", "told", "library", "voice", "model", "books", "worked", "team"] as const),
];
const partsOf = (changes: readonly KindChange[]): Part[] =>
  PARTS.filter((part) => changes.some((change) => change.part === part));

/** Whether something but a missing part keeps it back: a flow, or the library files it uses. */
const isHeld = ({ held_by, draft, files, too_long }: Kind): boolean =>
  held_by.length > 0 || retiredOf(draft?.shape, files).length > 0 || too_long !== null;

interface BlockedProps {
  readonly kind: Kind;
  readonly draft: Draft;
  readonly line: RefObject<HTMLSpanElement | null>;
  /** Whether it answers a press, and is told as it comes. */
  readonly isRefusal: boolean;
}

/** The library files that keep it back: retired, or too long together. */
function FilesBlock({ kind: { files, too_long: long }, draft, line, isRefusal }: BlockedProps) {
  const role = isRefusal ? "alert" : undefined;
  const retired = retiredOf(draft.shape, files);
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
  const { kind, draft, line, isRefusal } = props;
  const role = isRefusal ? "alert" : undefined;
  const missing = missingFrom(draft.shape);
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
  const lost = answersLost(kind.live.shape, draft.shape);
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
  readonly kind: Kind;
  readonly onKind: (kind: Kind) => void;
  readonly onApproved: () => void;
  /** Closed with nothing of it left to approve here, and why. */
  readonly onGone: (why: string) => void;
  readonly onClose: () => void;
}

/** Approves the draft as it was read here; what somebody changed since is read here before the next press. */
function useApprove({ kind, tries: loaded, onKind, onApproved, onGone }: Props & { readonly tries: Tries }) {
  const [opened] = useState(kind);
  const [read, setRead] = useState(kind);
  const [late, setLate] = useState<{ first: Changed; since: Shape } | null>(null);
  const [tries, setTries] = useState(loaded);
  /** Whether a test call ended as it was read, which is to be read before the next press. */
  const [isEnded, setEnded] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const approve = () =>
    once(async () => {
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
      const { first, now, failure } = sent;
      if (first !== null && first.what !== "changed") {
        onGone(saysFirstOverPage(first, todayInIndia(apiNow())));
        return;
      }
      const again = await kindsApi.tries(read.id);
      if (again.ok) setTries(again.body);
      const isOneEnded = again.ok && countedIn(again.body.callers).join() !== counted.join();
      if (first !== null) setLate({ first, since: newestShape(read) });
      // What holds it, or is still missing, is said over its words, in the place of what was changed before this press.
      else if (now !== null && isHeld(now)) setLate(null);
      else if (now !== null && isOneEnded) {
        setLate(null);
        setEnded(true);
      } else setRefusal(errorText(copy.changeErrors, failure));
      if (now !== null) setRead(now);
    });
  const isRefused = read !== opened;
  return { read, tries, isEnded, late, refusal, busy, approve, isRefused, line: useInSight(isRefused ? read : null) };
}

function Approval(props: Props & { readonly tries: Tries }) {
  const { read, tries, isEnded, late, refusal, busy, approve, isRefused, line } = useApprove(props);
  const { live, draft } = read;
  if (draft === null) return null;
  const before = live?.shape ?? null;
  const changes = before === null ? [] : changesBetween(before, draft.shape);
  const isBlocked = missingFrom(draft.shape).length > 0 || isHeld(read);
  const today = todayInIndia(apiNow());
  const { stands } = tries;
  const isTested = stands === "as_good" || stands === "nothing_to_compare";
  const isKept = !isBlocked && stands === "worse";
  const foot = (
    <>
      {/* "Keep changing" is the way out where it stands. */}
      {!isKept && <CancelButton disabled={busy} onClick={props.onClose} />}
      {!isBlocked && (
        <Button variant={isKept ? "secondary" : APPROVE_LOOK} busy={busy} onClick={() => void approve()}>
          {isTested || stands === "nothing_said" ? copy.approve.button : copy.approve.anyway}
        </Button>
      )}
      {isKept && (
        <Button variant="primary" disabled={busy} onClick={props.onClose}>
          {copy.approve.keep}
        </Button>
      )}
      {refusal !== null && <InlineMessage tone="error">{refusal}</InlineMessage>}
    </>
  );
  return (
    <Drawer title={copy.approve.title} sub={read.name} busy={busy} foot={foot} onClose={props.onClose}>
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
      <Blocked kind={read} draft={draft} line={line} isRefusal={isRefused && late === null} />
      {draft.set !== null && before !== null && (
        <p className={typeLook("secondary", styles.by)}>
          {copy.approve.by(changes.length, whoDid(draft.set), draft.set.at, today)}
        </p>
      )}
      {stands === "not_tested" && (
        <section className={form.group}>
          <h3 className={typeLook("card", form.ruleTitle)}>{copy.approve.test}</h3>
          <p className={styles.tested}>
            <Badge tone="attention">{before === null ? copy.approve.neverTested : copy.approve.notTested}</Badge>
          </p>
        </section>
      )}
      {(isTested || stands === "worse") && <ApproveTries tries={tries} />}
      {late !== null && <WhileReading {...late} now={draft.shape} files={read.files} />}
      {(before === null ? PARTS : partsOf(changes)).map((part) => (
        <PartRead
          key={part}
          title={copy.parts[part]}
          part={part}
          {...{ before, now: draft.shape, files: read.files }}
        />
      ))}
    </Drawer>
  );
}

/** Its tries are read as it opens, as one may have ended since the page was. */
export function ApproveKind(props: Props) {
  const { id, name } = props.kind;
  const [loaded, retry] = useLoad(useCallback(() => kindsApi.tries(id), [id]));
  if (loaded.state === "loaded") return <Approval {...props} tries={loaded.value} />;
  return (
    <Drawer title={copy.approve.title} sub={name} onClose={props.onClose}>
      {loaded.state === "loading" ? <PanelLoading /> : <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
    </Drawer>
  );
}
