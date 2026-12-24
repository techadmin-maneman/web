// Every message of a flow with new words, approved together from where the flow is published (./PublishDrawer.tsx).

import { FormDrawer } from "@maneman/ui/FormDrawer";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useCallback, useEffect, useState } from "react";
import { said as copy } from "../content/said.ts";
import { Approval } from "./Approval.tsx";
import { isToApprove, type MessageWords } from "./message-said.ts";
import { saidOf } from "./MessageDrawer.tsx";
import { messageWordsApi as api } from "./message-words-api.ts";
import type { FlowView } from "./flow-view.ts";
import type { MessageStep } from "./publish-words.ts";
import { movedWords, overWords, refusedWords } from "./useMessageWords.ts";

/** The words of several messages at once; the first that cannot be read tells for them all. */
async function wordsOfAll(steps: readonly MessageStep[]) {
  const answers = await Promise.all(steps.map(({ template }) => api.words(template)));
  const messages: MessageWords[] = [];
  for (const answer of answers) {
    if (!answer.ok) return answer;
    messages.push(answer.body.message);
  }
  return { ok: true, body: messages } as const;
}

interface Props {
  /** The flow they are in. */
  readonly flow: FlowView;
  readonly steps: readonly MessageStep[];
  /** Reads the flow again, whose checks tell of these words too. */
  readonly reread: () => Promise<void>;
  readonly onClose: () => void;
}

export function ApproveAll({ flow, steps: asked, reread, onClose }: Props) {
  // Each one approved leaves the flow's list of them: the drawer keeps to those it opened with.
  const [steps] = useState(asked);
  const read = useCallback(() => wordsOfAll(steps), [steps]);
  const [loaded, retry, answered] = useLoad(read);
  const [moved, setMoved] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const open = (valueOfLoad(loaded) ?? []).filter(isToApprove);
  const isNothingLeft = loaded.state === "loaded" && open.length === 0 && !busy;
  // Somebody else approved or discarded them all: the flow is read again, and says what it now waits on.
  useEffect(() => {
    if (isNothingLeft) void reread().then(onClose);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the last of them goes
  }, [isNothingLeft]);

  const nameOf = ({ message }: MessageWords) => steps.find(({ template }) => template === message)?.name ?? "";
  /** What others did meanwhile to the messages as last read, but for those approved by this press, which stopped at `seen`. */
  const changesTo = (now: readonly MessageWords[], seen: MessageWords): string | null => {
    const approved = open.slice(0, open.indexOf(seen));
    const isAlone = open.length === 1 && now.filter(isToApprove).every(({ message }) => message === seen.message);
    const told = (valueOfLoad(loaded) ?? []).flatMap((before) => {
      const each = now.find(({ message }) => message === before.message);
      if (each === undefined || (!isToApprove(each) && (!isToApprove(before) || approved.includes(before)))) return [];
      if (isToApprove(each) && isToApprove(before) && each.revision === before.revision) return [];
      const words = isToApprove(each) ? movedWords(each, before) : overWords(each, before);
      return isAlone ? words : copy.approve.ofOne(nameOf(before), words);
    });
    return told.length === 0 ? null : told.join(" ");
  };
  /** Reads them again, as someone changed one first: what is left to approve is then as it is now. */
  const readAgain = async (seen: MessageWords) => {
    const answer = await read();
    if (!answer.ok) {
      setRefusal(copy.approve.moved);
      return;
    }
    answered(answer.body);
    if (!answer.body.some(isToApprove)) return;
    await reread();
    setMoved(changesTo(answer.body, seen) ?? copy.approve.moved);
  };
  const approve = () =>
    void once(async () => {
      setMoved(null);
      setRefusal(null);
      for (const message of open) {
        const answer = await api.approve(message.message, message.revision ?? "");
        if (answer.ok) continue;
        if (answer.code === "superseded") return readAgain(message);
        // Those approved before it stay so: the next press takes what is left.
        const left = await read();
        if (left.ok) {
          answered(left.body);
          setMoved(changesTo(left.body, message));
        }
        setRefusal(refusedWords(answer, flow, message.message, message.new));
        return;
      }
      await reread();
      onClose();
    });

  if (loaded.state !== "loaded" || isNothingLeft) {
    return (
      <FormDrawer title={copy.approve.title} sub={flow.name} onClose={onClose}>
        {loaded.state === "failed" ? <PanelFailed onRetry={retry} requestId={loaded.requestId} /> : <PanelLoading />}
      </FormDrawer>
    );
  }
  return (
    <Approval
      // One alone has no heading of its own.
      name={open.length === 1 && open[0] !== undefined ? nameOf(open[0]) : flow.name}
      steps={open.map((message) => ({ id: message.message, name: nameOf(message), said: saidOf(message, null) }))}
      moved={moved}
      busy={busy}
      refusal={refusal}
      onApprove={approve}
      onClose={onClose}
    />
  );
}
