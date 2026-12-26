// What a push shows on a Care person's lock screen (apps/ops/sw/notice.ts;
// docs/decisions/0388-every-message-in-the-chat.md): that a message waits, why it comes first and for how long, naming
// no client, with a tap that opens the chat; and one shown whatever the push held. And the worker, built as one classic
// file, imports nothing the console imports, which would split it into chunks a classic worker cannot load.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { noticeOf, pageOf } from "../../../../apps/ops/sw/notice.ts";
import { PRIORITY_REASONS } from "../../../../src/policy/message-alerts.ts";

const CHAT = "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8e";
const OPENS = { tag: CHAT, open: `/messages#chat-${CHAT}` };
const pushed = (reason: string | null, waited: number) => noticeOf({ chat: CHAT, reason, waited });

describe("a push on the lock screen", () => {
  it("says a priority message's reason and how long it has waited", () => {
    expect(pushed("asked_for_person", 5)).toEqual({
      title: "Priority message",
      body: "Asked for a person. Waiting 5 min.",
      ...OPENS,
    });
    expect(pushed("problem", 59).body).toBe("Reported a problem. Waiting 59 min.");
    expect(pushed("visit_today", 60).body).toBe("Visit today. Waiting 1 h.");
    expect(pushed("visit_tomorrow", 185).body).toBe("Visit tomorrow. Waiting 3 h.");
  });

  it("leaves the wait out of one just sent", () => {
    expect(pushed("asked_for_person", 0).body).toBe("Asked for a person.");
  });

  it("has words for every reason the API gives", () => {
    for (const reason of PRIORITY_REASONS) expect(pushed(reason, 5).title).toBe("Priority message");
  });

  it("says any other message is new and waiting on us", () => {
    expect(pushed(null, 15)).toEqual({ title: "New message", body: "Waiting on us.", ...OPENS });
  });

  it("still shows one, opening the list, where the push says nothing it can read", () => {
    const unread = { title: "New message", body: "Waiting on us.", tag: "messages", open: "/messages" };
    for (const said of [
      null,
      "words",
      {},
      { chat: CHAT, reason: "toString", waited: 5 },
      { chat: CHAT, reason: null },
      { chat: "../../clients", reason: null, waited: 1 },
    ])
      expect(noticeOf(said)).toEqual(unread);
  });

  it("opens its chat from a tap, and the chats from one the worker before this showed, which kept no page", () => {
    expect(pageOf(pushed(null, 1))).toBe(OPENS.open);
    expect(pageOf(null)).toBe("/messages");
  });
});

describe("the worker's own modules", () => {
  it("import only each other and the kit's own for a worker, never a module the console imports", () => {
    const folder = "apps/ops/sw";
    const imports = readdirSync(folder)
      .filter((file) => file.endsWith(".ts"))
      .flatMap((file) =>
        [...readFileSync(`${folder}/${file}`, "utf8").matchAll(/from "([^"]+)"/g)].map((match) => match[1]),
      );
    const forWorkers = /^(\.\/[\w-]+|\.\.\/\.\.\/\.\.\/packages\/web-kit\/sw-open)\.ts$/;
    expect(imports.filter((path) => !forWorkers.test(path ?? ""))).toEqual([]);
  });
});
