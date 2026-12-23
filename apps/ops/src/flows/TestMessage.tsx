// "Send a test" of a message's words going out, to one of the team.

import { errorText } from "@maneman/web-kit/refusal";
import { said as copy } from "../content/said.ts";
import type { MessageWords } from "./message-said.ts";
import { messageWordsApi as api } from "./message-words-api.ts";
import { LANGUAGES } from "./said.ts";
import { SendTest } from "./SendTest.tsx";
import { Testers } from "./Testers.tsx";

interface Props {
  readonly name: string;
  readonly message: MessageWords;
  readonly onSent: (who: string) => void;
  readonly onClose: () => void;
}

export const TestMessage = ({ name, message, onSent, onClose }: Props) => (
  <Testers name={name} onClose={onClose}>
    {(people) => (
      <SendTest
        name={name}
        people={people}
        languages={LANGUAGES.flatMap(([each]) => (message.going[each] === null ? [] : [each]))}
        send={async (to, language) => {
          const answer = await api.test(message.message, { to, language, going_revision: message.going.revision });
          return answer.ok ? null : errorText(copy.test.errors, answer);
        }}
        onSent={onSent}
        onClose={onClose}
      />
    )}
  </Testers>
);
