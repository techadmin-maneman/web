// "Send a test" of a message's words going out, to one of the team.

import { errorText } from "@maneman/web-kit/refusal";
import { said as copy } from "../content/said.ts";
import type { MessageWords } from "./message-said.ts";
import { messageWordsApi as api } from "./message-words-api.ts";
import type { Language } from "./said.ts";
import { SendTest } from "./SendTest.tsx";
import { Testers } from "./Testers.tsx";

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

export const TestMessage = ({ name, message, passed, onSent, onMoved, onClose }: Props) => (
  <Testers name={name} onClose={onClose}>
    {(people) => (
      <SendTest
        name={name}
        people={people}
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
    )}
  </Testers>
);
