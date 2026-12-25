// "Send a test" of a call's approved words: it rings one of the team, and what it came to is told here and kept nowhere.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Notice } from "@maneman/ui/Notice";
import { apiNow } from "@maneman/web-kit/clock";
import { errorText } from "@maneman/web-kit/refusal";
import { useEffect, useRef, useState } from "react";
import { callSaid } from "../content/call-said.ts";
import { said as copy } from "../content/said.ts";
import { CallResult, type TestResult } from "./CallResult.tsx";
import { testedOf, type CallStanding } from "./call-said.ts";
import { callWordsApi as api, type CallAt } from "./call-words-api.ts";
import { LANGUAGES, type Language } from "./said.ts";
import { SendTest } from "./SendTest.tsx";
import { Testers } from "./Testers.tsx";

const ASK_EVERY_MS = 3000;
/** Past any call these scripts make: one still going by then is told of as not confirmed. */
const ASK_FOR_MS = 10 * 60_000;

const NOT_HEARD: TestResult = { result: "not_confirmed", seconds: 0, note: null, found: [], transcript: [] };
const NOT_PLACED: TestResult = { ...NOT_HEARD, result: "failed" };

interface Ended {
  readonly test: TestResult;
  readonly who: string;
  readonly at: string;
}

const pause = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** How the call ended, asked every few seconds until it has; a reading that fails is asked again. */
async function endOf(at: CallAt, call: string, isOpen: () => boolean): Promise<TestResult> {
  for (let waited = 0; waited < ASK_FOR_MS; waited += ASK_EVERY_MS) {
    await pause(ASK_EVERY_MS);
    if (!isOpen()) break;
    const now = await api.readTest(at, call);
    if (now.ok && now.body.state === "ended") return now.body;
    if (!now.ok && (now.code === "not_found" || now.code === "unavailable")) break;
  }
  return NOT_HEARD;
}

const firstName = (name: string): string => name.split(" ")[0] ?? name;

interface Props {
  readonly at: CallAt;
  readonly name: string;
  readonly call: CallStanding;
  /** The words are others by now: read again over which the refusal is said, and the test closed. */
  readonly onMoved: () => Promise<void>;
  readonly onClose: () => void;
}

export function TestCall({ at, name, call, onMoved, onClose }: Props) {
  const [ended, setEnded] = useState<Ended | null>(null);
  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);
  if (ended !== null) {
    const again = (
      <Button
        variant="secondary"
        size="small"
        icon={ACTION_ICONS.send}
        onClick={() => {
          setEnded(null);
        }}
      >
        {callSaid.test.again}
      </Button>
    );
    return (
      <FormDrawer title={copy.test.title} sub={name} foot={again} onClose={onClose}>
        <CallResult {...ended} />
      </FormDrawer>
    );
  }
  const words = testedOf(call);
  const languages = LANGUAGES.flatMap(([each]) => (words === null || words.words.script[each] === "" ? [] : [each]));
  /** Null once it has ended, however it did. */
  const ring = async (to: string, who: string, language: Language): Promise<string | null> => {
    const from = new Date(apiNow()).toISOString();
    const placed = await api.test(at, { to, language, revision: words?.revision ?? "" });
    if (!placed.ok && placed.code === "superseded") {
      await onMoved();
      return copy.test.moved;
    }
    if (!placed.ok) return errorText(callSaid.test.errors(who), placed);
    const { state, call: id } = placed.body;
    const notCalling = state === "not_placed" ? NOT_PLACED : NOT_HEARD;
    const test = id === null ? notCalling : await endOf(at, id, () => isOpen.current);
    setEnded({ test, who, at: from });
    return null;
  };
  return (
    <Testers name={name} onClose={onClose}>
      {(people) => (
        <SendTest
          name={name}
          people={people}
          languages={languages}
          send={(to, language) => ring(to, firstName(people.find(([email]) => email === to)?.[1] ?? to), language)}
          sending={(who) => (
            <Notice tone="info">
              <span role="status">{callSaid.test.calling(firstName(who))}</span>
            </Notice>
          )}
          onSent={() => undefined}
          onClose={onClose}
        />
      )}
    </Testers>
  );
}
