// A message about to be sent, and what is said in a chat, each kind in its place, for the library page's messages (./messages.tsx).

import { Bubble } from "../Bubble.tsx";
import { Button } from "../Button.tsx";
import { MessagePreview } from "../MessagePreview.tsx";
import styles from "./library-page.module.css";
import { nothing, shown } from "./sample.tsx";
import { LONG_NAME, SAID, STATES } from "./words.ts";

const { chat } = SAID;

const again = (
  <Button variant="secondary" size="small" onClick={nothing}>
    {chat.again}
  </Button>
);

export const chatSaid = [
  ...shown("MessagePreview", [[STATES.rest, () => <MessagePreview>{SAID.preview}</MessagePreview>]]),
  ...shown(
    "Bubble",
    [
      [
        STATES.rest,
        () => (
          <ol className={styles.said}>
            <Bubble kind="automatic" when={chat.whenAutomatic} buttons={chat.buttons}>
              {chat.automatic}
            </Bubble>
            <Bubble kind="theirs" when={chat.whenTheirs}>
              {chat.theirs}
            </Bubble>
            <Bubble kind="ours" when={chat.whenOurs}>
              {chat.ours}
            </Bubble>
            <Bubble kind="note" when={chat.whenNote}>
              {chat.note}
            </Bubble>
          </ol>
        ),
      ],
      [
        STATES.wrong,
        () => (
          <ol className={styles.said}>
            <Bubble kind="ours" when={chat.whenOurs} failed={chat.failed} action={again}>
              {chat.ours}
            </Bubble>
          </ol>
        ),
      ],
      [
        STATES.long,
        () => (
          <ol className={styles.said}>
            <Bubble kind="theirs" when={chat.whenTheirs}>
              {LONG_NAME}
            </Bubble>
          </ol>
        ),
      ],
    ],
    ["card"],
  ),
];
