// Every message and call of a flow with new words, approved together from where the flow is published (./PublishDrawer.tsx).

import { FormDrawer } from "@maneman/ui/FormDrawer";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useCallback, useEffect, useState } from "react";
import { said as copy } from "../content/said.ts";
import { Approval } from "./Approval.tsx";
import type { FlowView } from "./flow-view.ts";
import { approveWords, changesTo, isOpen, refusedWords, saidIn, wordsOfAll, type ReadWords } from "./to-approve.ts";
import type { ToApprove } from "./said.ts";

interface Props {
  /** The flow they are in. */
  readonly flow: FlowView;
  readonly steps: readonly ToApprove[];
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
  const open = (valueOfLoad(loaded) ?? []).filter(isOpen);
  const isNothingLeft = loaded.state === "loaded" && open.length === 0 && !busy;
  // Somebody else approved or discarded them all: the flow is read again, and says what it now waits on.
  useEffect(() => {
    if (isNothingLeft) void reread().then(onClose);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the last of them goes
  }, [isNothingLeft]);

  /** What others did to them, a press of ours having got as far as `at`: those it approved are no news. */
  const toldOf = (now: readonly ReadWords[], at: ReadWords) =>
    changesTo(now, { read: valueOfLoad(loaded) ?? [], approved: open.slice(0, open.indexOf(at)), at });
  /** Reads them again, as someone changed one first: what is left to approve is then as it is now. */
  const readAgain = async (seen: ReadWords) => {
    const answer = await read();
    if (!answer.ok) setRefusal(copy.approve.moved);
    else answered(answer.body);
    if (answer.ok && !answer.body.some(isOpen)) return;
    // A call approved changes the flow's draft, so the page's next change of it would else be refused as too late.
    await reread();
    if (!answer.ok) return;
    setMoved(toldOf(answer.body, seen) ?? copy.approve.moved);
  };
  const approve = () =>
    void once(async () => {
      setMoved(null);
      setRefusal(null);
      for (const words of open) {
        const answer = await approveWords(words);
        if (answer.ok) continue;
        if (answer.code === "superseded") return readAgain(words);
        // Those approved before it stay so: the next press takes what is left.
        const left = await read();
        if (left.ok) {
          answered(left.body);
          setMoved(toldOf(left.body, words));
        }
        setRefusal(refusedWords(words, answer, flow));
        await reread();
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
      name={open.length === 1 && open[0] !== undefined ? open[0].name : flow.name}
      steps={open.map((words) => ({ id: words.id, name: words.name, said: saidIn(words, flow) }))}
      moved={moved}
      busy={busy}
      refusal={refusal}
      onApprove={approve}
      onClose={onClose}
    />
  );
}
