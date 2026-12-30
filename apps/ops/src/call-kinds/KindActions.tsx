// What may be done with a whole kind of call, at the right of its page's head, and at the foot of a phone's: its draft
// approved or discarded, a version before brought back as a draft, and the kind retired or brought back; with all that
// opens over it, here and on its callers' page.

import { VERBS } from "@maneman/brand/action-icons";
import { ActionBar } from "@maneman/ui/ActionBar";
import { BarPlace } from "@maneman/ui/bar-place";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Notice } from "@maneman/ui/Notice";
import { Popover, PopoverItem } from "@maneman/ui/Popover";
import { Toast } from "@maneman/ui/Toast";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { changesBetween } from "@rules/policy/call-kinds.ts";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { focusHead } from "../lib/focus-head.ts";
import { mayBeIn } from "../lib/may-be-in.ts";
import { isOnCalls } from "./agent-state.ts";
import { ApproveKind } from "./ApproveKind.tsx";
import { APPROVE_LOOK } from "./approve-look.ts";
import { BothCalls } from "./BothCalls.tsx";
import { newestShape } from "./came-first.ts";
import { FlowLinks } from "./FlowLinks.tsx";
import { retiredOf } from "./kind-files.ts";
import { KindEdits, type Editing } from "./KindEdits.tsx";
import { FileLinks } from "./KindFiles.tsx";
import { useInSight } from "../lib/in-sight.ts";
import { kindsApi, type Kind, type Tries } from "./kinds-api.ts";
import { TestKind } from "./TestKind.tsx";
import { saysFirstOverPage, sendOver, wasMine } from "./sending.ts";
import { holdsItUp } from "./trying.ts";
import styles from "./kind-screen.module.css";

/** What is opened over a kind: `back` with the version it goes back to. */
type Ask =
  | { readonly what: "approve" }
  | { readonly what: "retire" | "discard" }
  /** A test call, with the caller to play where one was pressed. */
  | { readonly what: "test"; readonly caller?: string }
  | { readonly what: "back"; readonly version: number }
  | { readonly what: "edit"; readonly editing: Editing }
  /** Both calls of a caller, as they were when it was pressed. */
  | { readonly what: "heard"; readonly caller: Tries["callers"][number] };
/**
 * With the kind as it was when it was opened, for its words and for what it sends: the page has what somebody changed
 * since, and what is open is refused and says who did, never done to theirs.
 */
type Asked = Ask & { readonly over: Kind };

interface Came {
  readonly tone: "bad" | "warning";
  readonly words: ReactNode;
}

interface Write {
  /** The kind it is made over. */
  readonly over: Kind;
  readonly write: () => ReturnType<typeof kindsApi.kind>;
  readonly isIn: (now: Kind, code: string) => boolean | Promise<boolean>;
  readonly done: string | null;
}

/** Whether what was refused is on its way by now, or refused once more. */
const wasSentAgain =
  (was: Kind) =>
  ({ agent }: Kind) =>
    agent !== null && (agent.state !== "not_updated" || agent.fault?.since !== was.agent?.fault?.since);

const discarding = (over: Kind): Write => ({
  over,
  write: () => kindsApi.discard(over.id, over.revision),
  isIn: (now) => now.draft === null && now.live?.version === over.live?.version,
  done: copy.discard.done,
});
const goingBack = (over: Kind, version: number): Write => ({
  over,
  write: () => kindsApi.goBack(over.id, over.revision, version),
  isIn: (now, code) => mayBeIn(code) && now.revision !== over.revision && wasMine(now.draft?.set),
  done: null,
});

export function useKindActs(kind: Kind, onKind: (kind: Kind) => void) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [came, setCame] = useState<Came | null>(null);
  const [toast, setToast] = useState({ times: 0, words: "" });
  const [busy, once] = useOneAtATime();
  /** Whether what is being sent is the refused one again, which alone turns Try again's busy mark. */
  const [trying, setTrying] = useState(false);
  /** `over` is the kind as the page has it, or as what this is opened from held it. */
  const ask = (next: Ask | null, over = kind) => {
    setCame(null);
    setAsked(next && { ...next, over });
    if (next === null) focusHead();
  };
  const say = (words: string) => {
    setToast(({ times }) => ({ times: times + 1, words }));
  };
  const send = ({ over, write, isIn, done }: Write) =>
    once(async () => {
      ask(null);
      const sent = await sendOver(over, { write, isIn, onKind });
      if (sent.ok) {
        if (done !== null) say(done);
        return;
      }
      const { first, now, failure } = sent;
      if (failure.code === "in_use" && now !== null && now.used_by.length > 0) {
        const words = (
          <>
            <FlowLinks flows={now.used_by} />
            {copy.retire.used(now.used_by.length)}
          </>
        );
        setCame({ tone: "bad", words });
        return;
      }
      const retired = failure.fields?.[0] === "library" && now !== null ? retiredOf(now.live?.shape, now.files) : [];
      if (retired.length > 0) {
        const words = (
          <>
            <FileLinks files={retired} />
            {copy.restore.files(retired.length)}
          </>
        );
        setCame({ tone: "bad", words });
        return;
      }
      if (first === null) {
        setCame({ tone: "bad", words: errorText(copy.changeErrors, failure) });
        return;
      }
      setCame({ tone: "warning", words: saysFirstOverPage(first, todayInIndia(apiNow())) });
    });
  return {
    ...{ asked, ask, came, setCame, toast, say, busy, trying },
    discard: (over: Kind) => send(discarding(over)),
    goBack: (over: Kind, version: number) => send(goingBack(over, version)),
    retire: (over: Kind) =>
      send({
        over,
        write: () => kindsApi.retire(over.id),
        isIn: (now) => now.retired !== null,
        done: copy.retire.done,
      }),
    restore: () =>
      send({
        over: kind,
        write: () => kindsApi.restore(kind.id),
        isIn: (now) => now.retired === null,
        done: copy.restore.done,
      }),
    tryAgain: async () => {
      setTrying(true);
      await send({
        over: kind,
        write: () => kindsApi.tryAgain(kind.id),
        isIn: wasSentAgain(kind),
        done: null,
      });
      setTrying(false);
    },
  };
}
export type KindActs = ReturnType<typeof useKindActs>;

function More({ kind, acts: { ask, setCame, busy }, phone }: { kind: Kind; acts: KindActs; phone: boolean }) {
  return (
    <Popover
      look="box"
      label={copy.more}
      button={copy.more}
      settling={busy}
      align={phone ? "start" : "end"}
      side={phone ? "above" : "below"}
      className={phone ? styles.more : undefined}
    >
      {(close) => (
        <>
          {kind.draft !== null && kind.live !== null && (
            <PopoverItem
              settling={busy}
              onClick={() => {
                close();
                ask({ what: "discard" });
              }}
            >
              {copy.discard.button}
            </PopoverItem>
          )}
          <PopoverItem
            settling={busy}
            onClick={() => {
              close();
              if (kind.keeps) setCame({ tone: "bad", words: copy.retire.keeps(kind.name) });
              else ask({ what: "retire" });
            }}
          >
            {copy.retire.button}
          </PopoverItem>
        </>
      )}
    </Popover>
  );
}

/** The kind's buttons, for whoever may change it: in the page's head, or at the foot of a phone's. */
export function KindButtons(props: {
  readonly kind: Kind;
  readonly acts: KindActs;
  readonly phone: boolean;
  /** How the draft stands by its tries; null until that is read. */
  readonly stands: Tries["stands"] | null;
}) {
  const { kind, acts, phone, stands } = props;
  if (!kind.mine) return null;
  if (kind.retired !== null) {
    return (
      <PageActions>
        <Button icon={VERBS.restore} variant="secondary" busy={acts.busy} onClick={() => void acts.restore()}>
          {copy.restore.button}
        </Button>
      </PageActions>
    );
  }
  // A draft nobody tried, or one its tries hold up, is rung before it is approved.
  const isTestFirst = kind.draft !== null && (stands === "not_tested" || stands === "worse");
  const buttons = (
    <>
      <More kind={kind} acts={acts} phone={phone} />
      <Button
        words
        variant={isTestFirst ? "primary" : "secondary"}
        disabled={acts.busy}
        onClick={() => {
          acts.ask({ what: "test" });
        }}
      >
        {copy.test.button}
      </Button>
      {kind.draft !== null && (
        <Button
          words
          variant={stands === null || isTestFirst ? "secondary" : APPROVE_LOOK}
          disabled={acts.busy}
          onClick={() => {
            acts.ask({ what: "approve" });
          }}
        >
          {copy.approve.button}
        </Button>
      )}
    </>
  );
  if (!phone) return <PageActions>{buttons}</PageActions>;
  return (
    <BarPlace value={null}>
      <ActionBar className={styles.foot}>{buttons}</ActionBar>
    </BarPlace>
  );
}

/** What came of the last press, over the page's words. */
export function KindCame({ came, toast }: KindActs) {
  const line = useInSight(came);
  return (
    <>
      {came !== null && (
        <Notice tone={came.tone}>
          <span ref={line} role="alert">
            {came.words}
          </span>
        </Notice>
      )}
      {toast.times > 0 && <Toast key={toast.times}>{toast.words}</Toast>}
    </>
  );
}

interface AskedProps {
  readonly acts: KindActs;
  readonly onKind: (kind: Kind) => void;
  readonly onScored: () => void;
  /** Closed with nothing sent: its drawer read the test calls anew, so the page behind it is read again, the kind too. */
  readonly onClosed: () => void;
}

type InDrawer = Extract<Asked, { what: "approve" } | { what: "test" } | { what: "edit" } | { what: "heard" }>;

/**
 * What a drawer does to the page, done only while it is the one open: an answer that lands once it has closed would
 * close what was opened since, with what was typed there, or put back a kind the page has moved on from.
 */
function useWhileOpen(asked: InDrawer) {
  const open = useRef<InDrawer | null>(null);
  // Before the drawer's own effects, which may close it.
  useLayoutEffect(() => {
    open.current = asked;
    return () => {
      open.current = null;
    };
  }, [asked]);
  return <Given extends unknown[]>(act: (...given: Given) => void) =>
    (...given: Given) => {
      if (open.current === asked) act(...given);
    };
}

/** What opens in a drawer of its own. */
function AskedDrawer({
  acts: { ask, say, setCame },
  onKind: onPageKind,
  onScored,
  onClosed,
  asked,
  no,
}: AskedProps & { readonly asked: InDrawer; readonly no: () => void }) {
  const { over: kind } = asked;
  const whileOpen = useWhileOpen(asked);
  const onKind = whileOpen(onPageKind);
  const gone = whileOpen((words: string) => {
    no();
    setCame({ tone: "warning", words });
  });
  const closed = () => {
    no();
    onClosed();
  };
  switch (asked.what) {
    case "test":
      return <TestKind {...{ kind, onKind, onScored }} caller={asked.caller} onGone={gone} onClose={closed} />;
    case "approve":
      return (
        <ApproveKind
          kind={kind}
          onKind={onKind}
          onClose={closed}
          onApproved={whileOpen(() => {
            no();
            say(kind.agent?.fault?.why === "unreachable" ? copy.approve.doneAlone : copy.approve.done);
          })}
          onTest={(read) => {
            ask({ what: "test" }, read);
          }}
          onGone={gone}
        />
      );
    case "edit":
      return <KindEdits {...{ kind, onKind }} editing={asked.editing} onClose={no} />;
    case "heard": {
      const { caller } = asked;
      const mayRing = kind.mine && kind.retired === null;
      const ring = () => {
        ask({ what: "test", caller: caller.id }, kind);
      };
      const brief = () => {
        ask({ what: "edit", editing: { what: "brief" } }, kind);
      };
      return (
        <BothCalls
          {...{ kind, caller }}
          onRing={mayRing ? ring : null}
          onBrief={mayRing && holdsItUp(caller) ? brief : null}
          onClose={no}
        />
      );
    }
  }
}

/** What is asked before it is done, in a sheet, and all else in a drawer. */
export function KindAsked(props: AskedProps) {
  const { acts } = props;
  const { asked, ask, discard, goBack, retire } = acts;
  const no = () => {
    ask(null);
  };
  if (asked === null) return null;
  const { over } = asked;
  switch (asked.what) {
    case "discard": {
      const many = over.live === null ? 0 : changesBetween(over.live.shape, newestShape(over)).length;
      const { asks, body, stays, button, no: keep } = copy.discard;
      return (
        <ConfirmSheet
          act="call-kind.discard"
          title={asks(many)}
          body={isOnCalls(over) ? body : stays}
          yes={button}
          no={keep(many)}
          tone="danger"
          onYes={() => void discard(over)}
          onNo={no}
        />
      );
    }
    case "retire": {
      const { asks, body, button, no: keep } = copy.retire;
      return (
        <ConfirmSheet
          act="call-kind.retire"
          title={asks(over.name)}
          body={body}
          yes={button}
          no={keep}
          onYes={() => void retire(over)}
          onNo={no}
        />
      );
    }
    case "back": {
      const { asks, body, yes, no: notNow } = copy.history;
      const { version } = asked;
      return (
        <ConfirmSheet
          act="call-kind.go-back"
          title={asks}
          body={body(over.draft !== null)}
          yes={yes}
          no={notNow}
          onYes={() => void goBack(over, version)}
          onNo={no}
        />
      );
    }
    case "test":
    case "approve":
    case "edit":
    case "heard":
      return <AskedDrawer {...props} asked={asked} no={no} />;
  }
}
