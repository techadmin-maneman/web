// "Send a test" of a message's words going out: who on the team may get one is read as it opens (./SendTest.tsx).

import { FormDrawer } from "@maneman/ui/FormDrawer";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { errorText } from "@maneman/web-kit/refusal";
import { said as copy } from "../content/said.ts";
import { staffName } from "../lib/who.ts";
import type { MessageWords } from "./message-said.ts";
import { messageWordsApi as api } from "./message-words-api.ts";
import type { Language } from "./said.ts";
import { SendTest } from "./SendTest.tsx";

interface Props {
  readonly name: string;
  readonly message: MessageWords;
  /** The languages WhatsApp has passed its words in: a test goes in no other. */
  readonly passed: readonly Language[];
  readonly onSent: (who: string) => void;
  /** Reads the words again and closes the test, as they are no longer the ones read. */
  readonly onMoved: () => Promise<void>;
  readonly onClose: () => void;
}

export function TestMessage({ name, message, passed, onSent, onMoved, onClose }: Props) {
  const [loaded, retry] = useLoad(api.testers, "step testers");
  const emails = valueOfLoad(loaded)?.people ?? null;
  if (emails === null) {
    return (
      <FormDrawer title={copy.test.title} sub={name} onClose={onClose}>
        {loaded.state === "failed" ? <PanelFailed onRetry={retry} requestId={loaded.requestId} /> : <PanelLoading />}
      </FormDrawer>
    );
  }
  const names = emails.map(staffName);
  const isShared = (each: string) => names.filter((other) => other === each).length > 1;
  return (
    <SendTest
      name={name}
      people={emails.map((email) => [email, isShared(staffName(email)) ? email : staffName(email)])}
      languages={passed.filter((each) => message.going[each] !== null)}
      send={async (to, language) => {
        const answer = await api.test(message.message, { to, language, going_revision: message.going.revision });
        if (answer.ok) return null;
        if (answer.code !== "superseded") return errorText(copy.test.errors, answer);
        await onMoved();
        return copy.test.moved;
      }}
      onSent={onSent}
      onClose={onClose}
    />
  );
}
