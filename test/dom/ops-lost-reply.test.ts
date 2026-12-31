// A reply from a chat's box whose answer never came (apps/ops/src/care/lost-reply.ts): what the chat shows of it later is
// its answer, so words still in the box are not sent a second time. Every name and word here is made up.
// @vitest-environment jsdom

import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import type { ChatThread } from "../../apps/ops/src/care/care-api.ts";
import { useWriting } from "../../apps/ops/src/care/Composer.tsx";
import { care } from "../../apps/ops/src/content/care.ts";
import { contractChecked } from "./contract-fetch.ts";
import { renderHook } from "./render-hook.ts";

const ME = "care@maneman.test";
const SIGNED_IN = {
  ...{ signed_in_as: ME, sign_out: null, cities: [], every_city: true },
  staff: { enforced: false, listed: true, roles: [], may_call: [] },
};
const WORDS = "On our way.";
const { compose } = care;

let chats = 0;
let keys: (string | null)[] = [];

const out = (at: string, delivery: string, author = ME) => ({
  kind: "out",
  at,
  author,
  text: WORDS,
  delivery,
  photo: null,
});
/** A chat of its own for each test, as a lost reply is kept for the page's life. */
const chatOf = (id: string, items: readonly object[]) =>
  ({
    conversation: { id, no_contact: false, mobile: "+919810000001", instagram: null },
    items,
  }) as unknown as ChatThread;

beforeEach(() => {
  keys = [];
  const api = (url: string, init: RequestInit) => {
    if (url.includes("whoami")) return Promise.resolve(Response.json(SIGNED_IN));
    keys.push(new Headers(init.headers).get("Idempotency-Key"));
    return Promise.reject(new TypeError("lost"));
  };
  vi.stubGlobal("fetch", contractChecked("ops", api));
});

/** The box of a chat that holds `items`, its reply sent and its answer lost. */
async function lostIn(items: readonly object[]) {
  const id = `chat-${String((chats += 1))}`;
  const found: string[] = [];
  const hook = renderHook(
    (chat: ChatThread) =>
      useWriting(
        chat,
        false,
        () => undefined,
        (said) => found.push(said),
      ),
    chatOf(id, items),
  );
  const send = async () => {
    act(() => {
      hook.current().setText(WORDS);
    });
    await act(async () => {
      await hook.current().send();
    });
  };
  await send();
  expect(hook.current().failure?.code).toBe("unconfirmed");
  const shows = (now: readonly object[]) => {
    hook.rerender(chatOf(id, now));
  };
  return { hook, found, send, shows };
}

const EARLIER = out("2026-09-21T06:00:00.000Z", "sent");

it.each([
  ["sent", compose.sent],
  ["failed", compose.failed],
  ["unconfirmed", compose.unconfirmed],
])(
  "the chat shows it %s: the box is emptied, that is said, and the same words later are a new reply",
  async (delivery, words) => {
    const { hook, found, send, shows } = await lostIn([EARLIER]);
    // A colleague's reply after it is not what is spoken of.
    shows([
      EARLIER,
      out("2026-09-21T07:00:00.000Z", delivery),
      out("2026-09-21T07:01:00.000Z", "sent", "asha@maneman.test"),
    ]);
    expect([hook.current().text, hook.current().failure, found]).toEqual(["", null, [words]]);
    await send();
    expect(new Set(keys).size).toBe(2);
  },
);

it.each([
  ["nothing new", []],
  ["a colleague's same words", [out("2026-09-21T07:00:00.000Z", "sent", "asha@maneman.test")]],
])("the chat shows %s: the words stay, and go again by the same key", async (_what, more) => {
  const { hook, found, send, shows } = await lostIn([EARLIER]);
  shows([EARLIER, ...more]);
  expect([hook.current().text, found]).toEqual([WORDS, []]);
  await send();
  expect(new Set(keys).size).toBe(1);
});

it("found as other words are being typed, those stay and nothing is said", async () => {
  const { hook, found, shows } = await lostIn([]);
  act(() => {
    hook.current().setText("Prefers mornings");
  });
  shows([out("2026-09-21T07:00:00.000Z", "sent")]);
  expect([hook.current().text, found]).toEqual(["Prefers mornings", []]);
});

type Box = ReturnType<typeof useWriting>;
it.each([
  [
    "on Note",
    (box: Box) => {
      box.switchTo("note");
    },
    (box: Box) => {
      box.switchTo("reply");
    },
  ],
  [
    "being changed",
    (box: Box) => {
      box.setText(`${WORDS} S`);
    },
    (box: Box) => {
      box.setText(WORDS);
    },
  ],
])("found with the box %s: the same words after go by the same key, so the client has one", async (_how, off, back) => {
  const { hook, send, shows } = await lostIn([]);
  act(() => {
    off(hook.current());
  });
  shows([out("2026-09-21T07:00:00.000Z", "sent")]);
  act(() => {
    back(hook.current());
  });
  expect(hook.current().text).toBe(WORDS);
  await send();
  expect([keys.length, new Set(keys).size]).toEqual([2, 1]);
});

it("found with other words in the box: once those are gone, the same words are a new reply", async () => {
  const { hook, send, shows } = await lostIn([]);
  for (const words of ["Prefers mornings", ""]) {
    act(() => {
      hook.current().setText(words);
    });
    shows([out("2026-09-21T07:00:00.000Z", "sent")]);
  }
  await send();
  expect(new Set(keys).size).toBe(2);
});
