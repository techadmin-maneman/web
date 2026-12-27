// A flow's own actions, at the right of its page's head: renamed, copied, switched off or on, its draft discarded or
// published, and one never published deleted.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Notice } from "@maneman/ui/Notice";
import { Toast } from "@maneman/ui/Toast";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useMemo, useState } from "react";
import { editing as words } from "../content/flow-drawers.ts";
import { firstPublish, making, sharing } from "../content/flow-making.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { useAccess } from "../lib/access.ts";
import { focusHead } from "../lib/focus-head.ts";
import { go, settingsPath } from "../route.ts";
import { viewOf, type Flow } from "./flow-view.ts";
import { flowsApi } from "./flows-api.ts";
import { sayAt } from "./just-made.ts";
import { CopyFlow, RenameFlow } from "./NameFlow.tsx";
import { PublishDrawer } from "./PublishDrawer.tsx";
import type { Others } from "./SharedStarts.tsx";
import { SwitchOff, SwitchOn } from "./SwitchFlow.tsx";

type Asked = "rename" | "copy" | "delete" | "on" | "off" | "discard" | "publish";
type Sent = { readonly ok: true } | ({ readonly ok: false } & Failure);

/** That a flow is published, and which others went off with it. */
function publishedWords({ version }: Pick<Flow, "version">, goingOff: readonly string[]): string {
  const done = version === null ? firstPublish.done : words.publish.done;
  return goingOff.length === 0 ? done : `${done} ${sharing.nowOff(goingOff)}`;
}

/** What was chosen of the other flows, where any was asked of. */
const said = (others: Others) => (Object.keys(others).length === 0 ? {} : { others });

/** What is asked before it is done, and what came of it: a drawer stays open while it is sent, a sheet does not. */
function useAsked(flow: Flow, isPublishable: boolean, reread: () => Promise<void>) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [isMoved, setMoved] = useState(false);
  const [done, setDone] = useState({ times: 0, words: "" });
  const [busy, once] = useOneAtATime();
  // Someone else published or discarded it: the drawer goes, and does not open by itself at the next change.
  if (asked === "publish" && !isPublishable) setAsked(null);
  const inDrawer =
    asked === "publish" ||
    asked === "rename" ||
    asked === "copy" ||
    asked === "on" ||
    (asked === "off" && (flow.in_it ?? 0) > 0);
  const ask = (what: Asked | null) => () => {
    setRefusal(null);
    setMoved(false);
    setAsked(what);
  };
  const didIt = async (words: string) => {
    setAsked(null);
    setDone(({ times }) => ({ times: times + 1, words }));
    await reread();
    focusHead();
  };
  /** Sends it, and says what came of it but for a refusal `heard` sees to; answers whether it was done. */
  const send = async (
    call: () => Promise<Sent>,
    did: () => Promise<void>,
    heard: (code: string) => boolean | Promise<boolean> = () => false,
  ) => {
    let isDone = false;
    await once(async () => {
      setRefusal(null);
      setMoved(false);
      if (!inDrawer) setAsked(null);
      const answer = await call();
      isDone = answer.ok;
      if (answer.ok) await did();
      else if (!(await heard(answer.code))) setRefusal(errorText(words.errors, answer));
    });
    return isDone;
  };
  const turn = (on: boolean, stopsThem: boolean, others: Others = {}) =>
    send(
      () => flowsApi.turn(flow.id, { on, stop_them: stopsThem, ...said(others) }),
      () => didIt(words.turn.done[on ? "on" : "off"]),
      (code) => {
        // Another flow starts then too: whether it stays on is asked, and nothing was switched yet.
        if (code !== "shares_start" || asked === "on") return false;
        setAsked("on");
        return true;
      },
    );
  /** Refused as the flow is no longer as it was read: read again, so that what is said is so now. */
  const rereadAs = (moved: string) => async (code: string) => {
    if (code === moved) setMoved(true);
    await reread();
    return code === moved;
  };
  const publish = (based_on: string, others: Others, goingOff: readonly string[]) =>
    send(
      () => flowsApi.publish(flow.id, { based_on, ...said(others) }),
      () => didIt(publishedWords(flow, goingOff)),
      rereadAs("superseded"),
    );
  const discard = (mark: string) =>
    send(
      () => flowsApi.discard(flow.id, mark),
      () => didIt(words.discard.done),
    );
  const remove = () =>
    send(
      () => flowsApi.remove(flow.id),
      () => {
        const list = settingsPath("flows");
        sayAt(list, making.remove.done);
        go(list);
        return Promise.resolve();
      },
      rereadAs("not_changeable"),
    );
  return { asked, ask, didIt, turn, publish, discard, remove, done, isMoved, busy, refusal, inDrawer };
}

type Acts = ReturnType<typeof useAsked>;

/** What the drawer that publishes a flow reads; null where there is nothing to publish, or it cannot be read. */
function publishable(flow: Flow) {
  const { draft_state: state } = flow;
  const draft = viewOf(flow, "draft");
  if (state === null || draft === null) return null;
  if (flow.version === null) return { state, live: null, draft };
  const live = viewOf(flow, "live");
  return state.changes.length === 0 || live === null ? null : { state, live, draft };
}

/** Whether a copy can be made: nothing of it is locked, as the server asks, and it has something to copy. */
const mayCopy = (flow: Flow): boolean =>
  flow.step_locks !== null &&
  Object.keys(flow.step_locks).length === 0 &&
  viewOf(flow, flow.version === null ? "draft" : "live")?.definition.steps.some(
    ({ kind }) => kind === "message" || kind === "call",
  ) === true;

interface HeadProps {
  readonly flow: Flow;
  readonly acts: Acts;
  readonly isPublishable: boolean;
}

function HeadButtons({ flow, acts: { ask, turn, busy }, isPublishable }: HeadProps) {
  const isNew = flow.version === null;
  const hasDraft = flow.versions.some((version) => version.published_at === null);
  // Only this one sends from here: the others open a drawer, and wait.
  const pressed = usePressed(busy);
  const quiet = { variant: "secondary", size: "small", settling: busy } as const;
  return (
    <PageActions>
      <Button {...quiet} icon={ACTION_ICONS.pencil} onClick={ask("rename")}>
        {making.rename}
      </Button>
      {mayCopy(flow) && (
        <Button {...quiet} icon={ACTION_ICONS.copy} onClick={ask("copy")}>
          {making.copy}
        </Button>
      )}
      {isNew && (
        <Button {...quiet} icon={ACTION_ICONS.trash} onClick={ask("delete")}>
          {making.remove.button}
        </Button>
      )}
      {!isNew && flow.on && (
        <Button {...quiet} icon={ACTION_ICONS.powerOff} onClick={ask("off")}>
          {words.turn.off}
        </Button>
      )}
      {!isNew && !flow.on && (
        <Button {...quiet} icon={ACTION_ICONS.power} {...pressed("on", () => void turn(true, false))}>
          {words.turn.on}
        </Button>
      )}
      {!isNew && hasDraft && flow.mark !== null && (
        <Button {...quiet} icon={ACTION_ICONS.undo2} onClick={ask("discard")}>
          {words.discard.button}
        </Button>
      )}
      {isPublishable && (
        <Button {...quiet} variant="primary" icon={ACTION_ICONS.rocket} onClick={ask("publish")}>
          {words.publish.button}
        </Button>
      )}
    </PageActions>
  );
}

/** What came of a press, for a screen reader too. */
const Said = ({ tone, children }: { tone: "bad" | "warning"; children: string }) => (
  <Notice tone={tone}>
    <span role="alert">{children}</span>
  </Notice>
);

/** The question asked in a sheet, before its flow or its draft is gone. */
function SheetAsked({ flow, acts }: { flow: Flow; acts: Acts }) {
  const { asked, ask, discard, remove } = acts;
  const { mark } = flow;
  if (asked === "delete") {
    return (
      <ConfirmSheet
        title={making.remove.asks(flow.name)}
        body={making.remove.body}
        yes={making.remove.button}
        no={making.remove.keep}
        tone="danger"
        onYes={() => void remove()}
        onNo={ask(null)}
      />
    );
  }
  if (asked !== "discard" || mark === null) return null;
  const changes = flow.draft_state?.changes.length ?? 0;
  return (
    <ConfirmSheet
      title={words.discard.asks(changes)}
      body={words.discard.body}
      yes={words.discard.button}
      no={words.discard.keep(changes)}
      tone="danger"
      onYes={() => void discard(mark)}
      onNo={ask(null)}
    />
  );
}

export function FlowActions({ flow, reread }: { flow: Flow; reread: () => Promise<void> }) {
  const may = useAccess().mayCall("POST /api/flows/{id}/switch");
  const ready = useMemo(() => publishable(flow), [flow]);
  const live = useMemo(() => viewOf(flow, "live"), [flow]);
  const { mark } = flow;
  const isPublishable = ready !== null && mark !== null;
  const acts = useAsked(flow, isPublishable, reread);
  if (!may || flow.locked) return null;
  const { asked, ask, didIt, turn, publish, done, isMoved, busy, refusal, inDrawer } = acts;
  const drawer = { busy, refusal, onClose: ask(null) };
  return (
    <>
      <HeadButtons flow={flow} acts={acts} isPublishable={isPublishable} />
      {refusal !== null && !inDrawer && <Said tone="bad">{refusal}</Said>}
      {isMoved && asked === null && <Said tone="warning">{words.publish.gone}</Said>}
      {done.times > 0 && <Toast key={done.times}>{done.words}</Toast>}
      {asked === "publish" && isPublishable && (
        <PublishDrawer
          {...ready}
          {...drawer}
          isMoved={isMoved}
          reread={reread}
          onPublish={(others, goingOff) => publish(mark, others, goingOff)}
        />
      )}
      {asked === "rename" && (
        <RenameFlow flow={flow} reread={reread} onRenamed={() => didIt(making.renamed)} onClose={ask(null)} />
      )}
      {asked === "copy" && <CopyFlow flow={flow} onClose={ask(null)} />}
      {asked === "off" && <SwitchOff {...drawer} flow={flow} off={(stopsThem) => void turn(false, stopsThem)} />}
      {asked === "on" && live !== null && (
        <SwitchOn {...drawer} live={live} on={(others) => turn(true, false, others)} />
      )}
      <SheetAsked flow={flow} acts={acts} />
    </>
  );
}
