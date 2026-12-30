// Activity's sentences (apps/ops/src/activity/sentence.ts): every change the console can make reads as what was done,
// with the client or visit it touched named where its words leave the place, the file says the same, and the two lists
// that narrow the log sort each change as its sentence says it (src/domain/ops/activity-areas.ts).

import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROUTE_NEEDS } from "@rules/policy/console-routes.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { listMonth, yearInIndia } from "@maneman/web-kit/dates";
import { describe, expect, it } from "vitest";
import {
  areaOfAction,
  CALL_ACTIONS,
  CALL_AREAS,
  CALL_KINDS,
  doneByAction,
} from "../../../../src/domain/ops/activity-areas.ts";
import { AUDIT_ACTIONS } from "../../../../src/domain/platform/audit-actions.ts";
import { csvRows, sentenceOf, sentenceText } from "../../../../apps/ops/src/activity/sentence.ts";
import type { components } from "../../../../apps/ops/src/api-schema.ts";
import { activity } from "../../../../apps/ops/src/content/activity.ts";
import { clients } from "../../../../apps/ops/src/content/clients.ts";
import { MESSAGES } from "../../../../apps/ops/src/content/flows.ts";
import { settings } from "../../../../apps/ops/src/content/settings.ts";
import { shell } from "../../../../apps/ops/src/content/shell.ts";
import { needsAHand } from "../../../../apps/ops/src/content/tasks.ts";
import { alertTitle } from "../../../../apps/ops/src/lib/alert-title.ts";
import {
  CONSOLE_CALLS,
  DONE,
  ONE_CODE_MADE,
  OWN_DATA_EXPORTED,
  REMEDY_PAST_LIMIT,
  SESSION_CALLS,
} from "../../../../apps/ops/src/content/activity-sentences.ts";

const ROOT = join(import.meta.dirname, "../../../..");

type Entry = components["schemas"]["ActivityEntry"];

/** A call under a client's, a lead's or a visit's address: the log names the record it opens (src/http/audit.ts). */
const NAMES_A_RECORD = /^[A-Z]+ \/api\/(clients|leads|visits)\/\{id\}\//;

const entry = (over: Partial<Entry>): Entry => ({
  id: 1,
  at: "2026-11-24T05:44:00.000Z",
  surface: "ops",
  actor: { kind: "staff", id: "ops.lead@maneman.in", name: null },
  action: "ops.call",
  subject: null,
  detail: null,
  ...over,
});

describe("Activity's words for the console's calls", () => {
  const writes = Object.keys(ROUTE_NEEDS).filter((call) => !call.startsWith("GET "));

  it("says what each change the console can make was", () => {
    for (const call of writes) expect(CONSOLE_CALLS[call], call).toBeTruthy();
  });

  it("leaves the record's place in the words exactly where the log names a record", () => {
    for (const call of writes) expect(CONSOLE_CALLS[call]?.includes("{name}"), call).toBe(NAMES_A_RECORD.test(call));
  });

  it("leaves no more than one place for a name in any sentence", () => {
    for (const said of [...Object.values(CONSOLE_CALLS), ...Object.values(DONE)]) {
      expect(said.split("{name}").length, said).toBeLessThanOrEqual(2);
    }
  });
});

/** The first of `rules` a call matches, each pattern read as SQLite's GLOB reads those used: * for anything. */
const ruled = <To>(rules: readonly (readonly [pattern: string, is: To])[], said: string): To | undefined =>
  rules.find(([pattern]) => {
    const inWords = pattern.replace(/[.?+^${}()|\\]/g, "\\$&").replaceAll("*", ".*");
    return new RegExp(`^${inWords}$`).test(said);
  })?.[1];

describe("Activity's words for the records the log names", () => {
  /** The kinds of record an entry written in the Worker's code gives by name. */
  const kinds = new Set(
    globSync("src/**/*.ts", { cwd: ROOT }).flatMap((file) =>
      [
        ...readFileSync(join(ROOT, file), "utf8").matchAll(
          /(?:subject:\s*|Entry\(\s*[^;{}]*?,\s*"[a-z_.]+",\s*)\{\s*kind:\s*"([a-z_]+)"/g,
        ),
      ].map((match) => match[1] ?? ""),
    ),
  );

  /** The kinds the log reads a record's name for, however the code that writes them gives them. */
  const named = [
    ...readFileSync(join(ROOT, "src/domain/ops/activity.ts"), "utf8").matchAll(/WHEN '([a-z_]+)' THEN/g),
  ].map((match) => match[1] ?? "");

  it("has a word for each kind", () => {
    expect(kinds.size).toBeGreaterThan(40);
    expect(named.length).toBeGreaterThan(20);
    expect([...kinds, ...named].filter((kind) => !Object.hasOwn(activity.kinds, kind))).toEqual([]);
  });

  it("names a message given new words as the Flows page names it, else as the Words page does", () => {
    const subject = { kind: "message_words", id: "fit_nudge_v1", label: "Messages, the nudge" };
    const said = (detail: Entry["detail"]) =>
      sentenceText(sentenceOf(entry({ action: "message_words.set", subject, detail })));
    expect(said({ language: "en", flow: "after", step: "nudge" })).toContain(MESSAGES["after.nudge"]);
    expect(said({ language: "en", flow: "after", step: "gone" })).toContain("Messages, the nudge");
  });
});

describe("the lists that narrow the log", () => {
  const calls = Object.entries({ ...CONSOLE_CALLS, ...SESSION_CALLS })
    .filter(([call]) => !call.startsWith("GET "))
    .map(([call, words = ""]) => ({ call, made: call.replace(/\{[^}]+\}/g, "x-1"), words }));
  const own = AUDIT_ACTIONS.filter((action) => !(CALL_ACTIONS as readonly string[]).includes(action));

  it("puts every change an app or the console can ask for, and every action, in an area", () => {
    for (const { call, made } of calls) expect(ruled(CALL_AREAS, made.split(" ")[1] ?? ""), call).toBeDefined();
    for (const action of own) expect(areaOfAction(action), action).not.toBeNull();
  });

  it("sorts what was done as its sentence says it", () => {
    const said: readonly (readonly [RegExp, string])[] = [
      [/^(deleted|erased|removed) /, "deleted"],
      [/^(cancelled|withdrew) /, "cancelled"],
      [/^(added|made (?!changes)) /, "added"],
      [/^(changed|made changes|renamed|moved|paused|resumed|retired|restored) /, "changed"],
    ];
    const sorted = [
      ...calls.map(({ call, made, words }) => ({ from: call, words, is: ruled(CALL_KINDS, made) })),
      ...own.map((action) => ({ from: action, words: DONE[action], is: doneByAction(action) })),
    ];
    for (const { from, words, is } of sorted) {
      const should = said.find(([verb]) => verb.test(words))?.[1];
      if (should !== undefined) expect(is, `${from}: ${words}`).toBe(should);
    }
  });

  it("sends a technician's kit to Stock, whichever of its two entries is read", () => {
    expect(ruled(CALL_AREAS, "/api/technicians/t-1/kit/deliveries")).toBe("stock");
    expect(areaOfAction("items.send")).toBe("stock");
  });

  it("counts a code taken off a visit as a change, and a look as none of them", () => {
    expect(doneByAction("discount_code.remove")).toBe("changed");
    expect(doneByAction("data.export")).toBeNull();
    expect(doneByAction("photo.view")).toBeNull();
    expect(doneByAction("payment.link_not_sent")).toBeNull();
  });
});

describe("an entry as a sentence", () => {
  it("names the visit's client where a console call to a visit leaves the place", () => {
    const said = sentenceOf(
      entry({
        subject: { kind: "appointment", id: "a-1", label: "Neha Kapoor" },
        detail: { method: "POST", route: "/api/visits/:id/cancel", path: "/api/visits/a-1/cancel" },
      }),
    );
    expect(sentenceText(said)).toBe("Ops Lead cancelled a visit for Neha Kapoor");
    expect(said.named?.opens).toEqual({ kind: "visit", id: "a-1" });
  });

  it("says a payment link sent again went nowhere, by ops or from the technician's close", () => {
    const notSent = {
      action: "payment.link_not_sent",
      subject: { kind: "appointment", id: "a-1", label: "Neha Kapoor" },
      detail: { outcome: "closed" },
    } as const;
    expect(sentenceText(sentenceOf(entry(notSent)))).toBe("Ops Lead couldn’t resend a payment link to Neha Kapoor");
    const technician = { kind: "technician", id: "t-1", name: "Sandeep Yadav" } as const;
    expect(sentenceText(sentenceOf(entry({ ...notSent, surface: "tech", actor: technician })))).toBe(
      "Sandeep Yadav couldn’t resend a payment link to Neha Kapoor",
    );
  });

  it("names a technician's visit by its client, and the technician by their own page", () => {
    const said = sentenceOf(
      entry({
        surface: "tech",
        actor: { kind: "technician", id: "t-1", name: "Sandeep Yadav" },
        action: "tech.call",
        subject: { kind: "appointment", id: "a-1", label: "Neha Kapoor" },
        detail: { method: "POST", route: "/api/tech/jobs/:id/outcome", path: "/api/tech/jobs/a-1/outcome" },
      }),
    );
    expect(sentenceText(said)).toBe("Sandeep Yadav closed the visit for Neha Kapoor");
    expect(said.who.opens).toEqual({ kind: "technician", id: "t-1" });
  });

  it("never names a client's own record after their name", () => {
    const said = sentenceOf(
      entry({
        surface: "client",
        actor: { kind: "client", id: "p-1", name: "Neha Kapoor" },
        action: "visit.move_accepted",
        subject: { kind: "appointment", id: "a-1", label: "Neha Kapoor" },
      }),
    );
    expect(sentenceText(said)).toBe("Neha Kapoor accepted a new day");
  });

  it("drops the place, and the word that led to it, where the record has no name to give", () => {
    const said = sentenceOf(
      entry({
        action: "visit.lost_reason",
        subject: { kind: "x", id: "0a1b2c3d-4e5f-4a1b-8c2d-1e2f3a4b5c6d", label: null },
      }),
    );
    expect(sentenceText(said)).toBe("Ops Lead recorded why the visit did not go ahead");
  });

  it("calls an erased client a client, and still links their record", () => {
    const said = sentenceOf(entry({ action: "person.erase", subject: { kind: "person", id: "p-2", label: null } }));
    expect(sentenceText(said)).toBe(`Ops Lead erased the record of ${activity.someClient}`);
    expect(said.named?.opens).toEqual({ kind: "client", id: "p-2" });
  });

  it("reads a page opened as that, on the record it opened", () => {
    const said = sentenceOf(
      entry({
        subject: { kind: "person", id: "p-1", label: "Neha Kapoor" },
        detail: { method: "GET", route: "/api/clients/:id", path: "/api/clients/p-1" },
      }),
    );
    expect(sentenceText(said)).toBe("Ops Lead opened the record of Neha Kapoor");
  });

  it("says which of a client's lists was opened, and only that a page was where the list was everyone's", () => {
    const neha = { kind: "person", id: "0190a000-0000-7000-8000-0000000000aa", label: "Neha Kapoor" };
    const said = (path: string, subject: Entry["subject"]) =>
      sentenceText(sentenceOf(entry({ subject, detail: { method: "GET", route: path, path } })));

    expect(said("/api/conversations", neha)).toBe("Ops Lead opened the messages with Neha Kapoor");
    expect(said("/api/tasks", neha)).toBe("Ops Lead opened the tasks for Neha Kapoor");
    expect(said("/api/activity", neha)).toBe("Ops Lead opened the activity for Neha Kapoor");
    expect(said("/api/visits/availability", neha)).toBe("Ops Lead opened the visit times for Neha Kapoor");
    expect(said("/api/tasks", null)).toBe("Ops Lead opened a page in the console");
  });

  it("reads asking what cancelling a visit gives back as opening it, not as the cancel", () => {
    const cancel = { method: "POST", route: "/api/visits/:id/cancel", path: "/api/visits/v-1/cancel" };
    const said = sentenceOf(
      entry({ subject: { kind: "appointment", id: "v-1", label: "Neha Kapoor" }, detail: { ...cancel, asks: true } }),
    );
    expect(sentenceText(said)).toBe("Ops Lead opened the visit for Neha Kapoor");
  });

  it("names the member of staff whose Care days were set, and not one's own", () => {
    const set = (id: string) =>
      sentenceText(sentenceOf(entry({ action: "care_rota.set", subject: { kind: "staff", id, label: null } })));
    expect(set("rishabh@maneman.in")).toBe("Ops Lead set the Care days off for Rishabh");
    expect(set("ops.lead@maneman.in")).toBe("Ops Lead set the Care days off");
  });

  it("never names an actor's own record after their name: a technician handing back their kit", () => {
    const said = sentenceOf(
      entry({
        surface: "tech",
        actor: { kind: "technician", id: "t-1", name: "Sandeep Yadav" },
        action: "stock.hand_back",
        subject: { kind: "technician", id: "t-1", label: "Sandeep Yadav" },
      }),
    );
    expect(sentenceText(said)).toBe(`Sandeep Yadav ${DONE["stock.hand_back"]}`);
    expect(said.named).toBeNull();
  });

  it("names the client whose visit a discount code went on or came off", () => {
    for (const action of ["discount_code.apply", "discount_code.remove"] as const) {
      const said = sentenceOf(entry({ action, subject: { kind: "appointment", id: "a-1", label: "Neha Kapoor" } }));
      expect(sentenceText(said), action).toBe(`Ops Lead ${DONE[action].replace("{name}", "Neha Kapoor")}`);
      expect(said.named?.opens, action).toEqual({ kind: "visit", id: "a-1" });
    }
  });

  it("says a remedy was given past the limit, where its giver's giving was the approval", () => {
    const given = (detail: Entry["detail"]) =>
      sentenceText(
        sentenceOf(
          entry({ action: "remedy.give", subject: { kind: "remedy", id: "r-1", label: "Neha Kapoor" }, detail }),
        ),
      );
    expect(given({ visits: 1, past_limit: true })).toBe(
      `Ops Lead ${REMEDY_PAST_LIMIT.replace("{name}", "Neha Kapoor")}`,
    );
    expect(given({ visits: 1 })).toBe(`Ops Lead ${DONE["remedy.give"].replace("{name}", "Neha Kapoor")}`);
  });

  it("is the assistant's where it was done on a call, and says so", () => {
    const subject = { kind: "person", id: "p-1", label: "Neha Kapoor" };
    const said = (action: Entry["action"], id: string, detail: Entry["detail"]) =>
      sentenceText(sentenceOf(entry({ action, subject, actor: { kind: "system", id, name: null }, detail })));
    expect(said("visit.book", "calls", { call: "c-1" })).toBe("Assistant booked a demo for Neha Kapoor on a call");
    expect(said("visit.move", "calls", { call: "c-1" })).toBe("Assistant moved a visit for Neha Kapoor on a call");
    expect(said("visit.book", "launches", {})).toBe("System booked a visit for Neha Kapoor");
  });

  // "Ops deleted a discount code", of three that day: which one was in the details alone.
  it("names what was changed: a code by its code, and what has no name by what it is", () => {
    const said = (over: Partial<Entry>) => sentenceText(sentenceOf(entry(over)));
    const code = { kind: "discount_code", id: "dc-1", label: "TEST1" };
    const december = listMonth("2026-12-01", yearInIndia(apiNow()));
    expect(said({ action: "discount_code.delete", subject: code })).toBe("Ops Lead deleted discount code TEST1");
    expect(said({ action: "discount_code.make", subject: code, detail: { count: 1 } })).toBe(
      `Ops Lead ${ONE_CODE_MADE.replace("{name}", "TEST1")}`,
    );
    expect(
      said({
        action: "blackout.add",
        subject: { kind: "blackout", id: "2027-01-14", label: null },
        detail: { from: "2027-01-14", to: "2027-01-16", city: "Gurgaon" },
      }),
    ).toBe(
      `Ops Lead closed ${settings.blackouts.named(settings.blackouts.period("2027-01-14", "2027-01-16"), "Gurgaon")}`,
    );
    expect(
      said({ action: "target.set", subject: { kind: "target", id: "2026-12-01/Gurgaon/revenue", label: null } }),
    ).toBe(`Ops Lead ${DONE["target.set"].replace("{name}", activity.target("Revenue", "Gurgaon", december))}`);
    expect(said({ action: "consent.switch", detail: { purpose: "whatsapp_launches", granted: false } })).toBe(
      `Ops Lead ${DONE["consent.switch"].replace("{name}", clients.consents.purposes.whatsapp_launches)}`,
    );
    expect(said({ action: "alert.resolve", detail: { kind: "message_failed" } })).toBe(
      `Ops Lead ${DONE["alert.resolve"].replace("{name}", alertTitle("message_failed"))}`,
    );
  });

  it("names every alert of a refund that did not go through the same way", () => {
    for (const kind of [
      "refund_failed",
      "hold_refund_failed",
      "payment_refund",
      "custom_order_refund",
      "add_on_refund",
      "fit_refund",
    ])
      expect(alertTitle(kind), kind).toBe(alertTitle("cancel_refund_failed"));
  });

  it("names an alert of a refund Razorpay gave no answer to as one to check, not as one that failed", () => {
    expect(alertTitle("payment_refund", true)).toBe(needsAHand.refundToCheck);
    const said = entry({ action: "alert.resolve", detail: { kind: "payment_refund", unanswered: true } });
    expect(sentenceText(sentenceOf(said))).toBe(
      `Ops Lead ${DONE["alert.resolve"].replace("{name}", needsAHand.refundToCheck)}`,
    );
  });

  it("names a client's chat or remedy by the client, with no page of its own to open", () => {
    const said = sentenceOf(
      entry({ action: "chat.close", subject: { kind: "conversation", id: "cv-1", label: "Neha Kapoor" } }),
    );
    expect(sentenceText(said)).toBe("Ops Lead closed the chat with Neha Kapoor");
    expect(said.named?.opens).toBeNull();
  });

  it("calls a job of ours System, its own name kept for the details", () => {
    const job = { kind: "system", id: "launches", name: null } as const;
    const said = sentenceOf(
      entry({ actor: job, action: "pincode.launch", subject: { kind: "pincode", id: "201313", label: null } }),
    );
    expect(sentenceText(said)).toBe(`${shell.serviceToken} launched pincode 201313`);
  });

  it("says a client exported their own data, not a client's", () => {
    const said = sentenceOf(
      entry({
        surface: "client",
        actor: { kind: "client", id: "p-1", name: "Neha Kapoor" },
        action: "data.export",
        subject: { kind: "person", id: "p-1", label: "Neha Kapoor" },
      }),
    );
    expect(sentenceText(said)).toBe(`Neha Kapoor ${OWN_DATA_EXPORTED}`);
  });

  it("marks a refused call as refused", () => {
    const refused = { method: "POST", route: "/api/spend", path: "/api/spend", refused: { status: "409" } };
    expect(sentenceOf(entry({ detail: refused })).refused).toBe(true);
  });
});

describe("the file Activity downloads", () => {
  it("writes a row an entry, its sentence beside the call and the record it touched", () => {
    const [head, row] = csvRows([
      entry({
        subject: { kind: "person", id: "p-1", label: "Neha Kapoor" },
        detail: { method: "POST", route: "/api/clients/:id/notes", path: "/api/clients/p-1/notes" },
      }),
    ]);
    expect(head).toHaveLength(row?.length ?? 0);
    expect(row).toEqual([
      "2026-11-24 11:14",
      "ops.lead@maneman.in",
      activity.actors.staff,
      activity.surfaces.ops,
      "Ops Lead wrote a note on Neha Kapoor",
      activity.actions["ops.call"],
      "POST /api/clients/{id}/notes",
      "/api/clients/p-1/notes",
      activity.kinds.person ?? "person",
      "Neha Kapoor",
      "p-1",
      "",
    ]);
  });

  it("names an action an earlier build logged by its code", () => {
    const old = entry({ action: "retired.action" as Entry["action"] });
    expect(csvRows([old])[1]?.[5]).toBe("retired.action");
  });
});
