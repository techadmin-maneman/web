// The messages that have an alert beside them in the client's app (docs/decisions/0255-client-alerts-and-push.md):
// every kind but WhatsApp's own, the same in the rule and in the trigger that writes them.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MESSAGE_KINDS } from "../../../src/config/message-kinds.ts";
import { WHATSAPP_ONLY } from "../../../src/policy/client-alerts.ts";

describe("the client's alerts beside messages", () => {
  // The triggers as they stand: those of the newest migration that makes them again, whichever it is.
  it("leave out, in each of the triggers on messages, exactly the kinds the rule calls WhatsApp's own", () => {
    const newest = readdirSync("migrations")
      .filter((name) => name.endsWith(".sql"))
      .sort()
      .map((name) => readFileSync(`migrations/${name}`, "utf8"))
      .filter((text) => text.includes("CREATE TRIGGER client_app_alerts_beside_messages_ready"))
      .at(-1);
    const sql = newest ?? "";
    const lists = [...sql.matchAll(/NEW\.kind NOT IN \(([\s\S]*?)\)/g)].map((match) =>
      [...(match[1] ?? "").matchAll(/'(\w+)'/g)].map((kind) => kind[1]).sort(),
    );
    expect(lists).toEqual([[...WHATSAPP_ONLY].sort(), [...WHATSAPP_ONLY].sort()]);
  });

  it("leave out only kinds there are", () => {
    expect(WHATSAPP_ONLY.filter((kind) => !(MESSAGE_KINDS as readonly string[]).includes(kind))).toEqual([]);
  });
});
