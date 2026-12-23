// Every message of a flow with new words, approved together from where the flow is published (./PublishDrawer.tsx).

import { FormDrawer } from "@maneman/ui/FormDrawer";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useEffect, useState } from "react";
import { said as copy } from "../content/said.ts";
import { Approval } from "./Approval.tsx";
import { isToApprove, type MessageWords } from "./message-said.ts";
import { saidOf } from "./MessageDrawer.tsx";
import { messageWordsApi as api } from "./message-words-api.ts";
import type { MessageStep } from "./publish-words.ts";
import { movedWords } from "./useMessageWords.ts";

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
  readonly name: string;
  readonly steps: readonly MessageStep[];
  /** Reads the flow again, whose checks tell of these words too. */
  readonly reread: () => Promise<void>;
  readonly onClose: () => void;
}

export function ApproveAll({ name, steps: asked, reread, onClose }: Props) {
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

  /** Reads them again, as someone changed one first: what is left to approve is then as it is now. */
  const readAgain = async (seen: MessageWords) => {
    const answer = await read();
    if (!answer.ok) {
      setRefusal(copy.errors.superseded);
      return;
    }
    answered(answer.body);
    const now = answer.body.find(({ message }) => message === seen.message) ?? null;
    if (!answer.body.some(isToApprove)) return;
    await reread();
    setMoved(movedWords(now, seen));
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
        if (left.ok) answered(left.body);
        setRefusal(errorText(copy.errors, answer));
        return;
      }
      await reread();
      onClose();
    });

  if (loaded.state !== "loaded" || isNothingLeft) {
    return (
      <FormDrawer title={copy.approve.title} sub={name} onClose={onClose}>
        {loaded.state === "failed" ? <PanelFailed onRetry={retry} requestId={loaded.requestId} /> : <PanelLoading />}
      </FormDrawer>
    );
  }
  return (
    <Approval
      name={name}
      steps={open.map((message) => ({
        id: message.message,
        name: steps.find(({ template }) => template === message.message)?.name ?? "",
        said: saidOf(message, null),
      }))}
      moved={moved}
      busy={busy}
      refusal={refusal}
      onApprove={approve}
      onClose={onClose}
    />
  );
}
