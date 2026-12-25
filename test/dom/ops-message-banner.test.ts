// The messages waiting on us, on every console page (apps/ops/src/frame/MessageBanner.tsx;
// docs/decisions/0388-every-message-in-the-chat.md): the priority ones, the longest waiting named with why and the way
// to its chat; and, for someone whose phones ring, that this device's alerts are off and the way to turn them on.

import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MessageAlerts } from "../../apps/ops/src/api.ts";
import { shell } from "../../apps/ops/src/content/shell.ts";
import { MessageBanner } from "../../apps/ops/src/frame/MessageBanner.tsx";
import { phoneWords } from "../../apps/ops/src/lib/phone.ts";
import { indiaClock, indiaDate, shortDate } from "../../packages/web-kit/dates.ts";
import {
  browser,
  buttonOf,
  NOTHING_WAITING,
  openConsole,
  press,
  SUBSCRIBED,
  type Console,
} from "./ops-alerts-fixtures.ts";
import { drawMessages } from "./draw-messages.ts";

const copy = shell.messages;

type Waiting = MessageAlerts["priority"][number];

const KNOWN: Waiting = {
  conversation_id: "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8e",
  name: "Arjun Mehta",
  mobile: "+919810000001",
  reason: "asked_for_person",
  since: "2026-11-26T06:20:00.000Z",
};

const STRANGER: Waiting = {
  conversation_id: "9d2e0a5c-6f7b-4c8d-8e9f-4a5b6c7d8e9f",
  name: null,
  mobile: "+919811112222",
  reason: "problem",
  since: "2026-11-25T16:40:00.000Z",
};

let ops: Console;
const draw = () => ops.draw(createElement(MessageBanner));

/** The page beneath the banner, which takes the focus when the banner's button goes. */
function pageBeneath(): HTMLElement {
  const content = document.createElement("main");
  content.id = "content";
  content.tabIndex = -1;
  ops.page.after(content);
  return content;
}
const link = () => ops.page.querySelector("a");

/** A time as the banner keeps it, whole on one line. */
const clock = (instant: string) => indiaClock(instant).replace(" ", "\u00a0");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-26T07:00:00.000Z") });
  ops = openConsole();
});

afterEach(() => {
  ops.leave();
  vi.useRealTimers();
});

describe("the priority messages waiting", () => {
  it("are named by the client, why they come first and the time today, with the way to the chat", async () => {
    ops.alerts = { ...NOTHING_WAITING, priority: [KNOWN], waiting: 1 };
    await draw();
    expect(ops.page.textContent).toContain(copy.title(1, clock(KNOWN.since)));
    expect(ops.page.textContent).toContain(copy.line("Arjun Mehta", copy.why.asked_for_person));
    expect(link()?.getAttribute("href")).toBe(`/messages#chat-${KNOWN.conversation_id}`);
    expect(link()?.textContent).toContain(copy.openChat);
  });

  it("are counted, the first from an earlier day by its day, and a number we don't know by its number", async () => {
    ops.alerts = { ...NOTHING_WAITING, priority: [STRANGER, KNOWN], waiting: 2 };
    await draw();
    const since = `${shortDate(indiaDate(STRANGER.since)).replaceAll(" ", "\u00a0")}, ${clock(STRANGER.since)}`;
    expect(ops.page.textContent).toContain(copy.title(2, since));
    expect(ops.page.textContent).toContain(copy.line(phoneWords(STRANGER.mobile), copy.why.problem));
    expect(link()?.getAttribute("href")).toContain(STRANGER.conversation_id);
  });

  it("draw nothing where none waits, and where other messages alone do", async () => {
    ops.alerts = { ...NOTHING_WAITING, waiting: 4, urgent: true };
    await draw();
    expect(ops.page.textContent).toBe("");
  });
});

describe("this device's alerts", () => {
  drawMessages();
  const permissions = () => ops.page.querySelector('[role="status"]')?.textContent ?? "";

  // First here, as a page gives the subscription again once.
  it("are given again as the console opens where they are on, its worker registered where the browser let it go", async () => {
    const registered = browser("granted");
    await draw();
    expect(registered).toEqual(["/sw.js"]);
    expect(ops.given).toEqual([SUBSCRIBED]);
    // Nobody pressed anything, so a drawer opened meanwhile can be left.
    expect(ops.held).toEqual([false]);
    expect(ops.page.textContent).toBe("");
  });

  it("are said to be off, and turned on from the tap, the line gone and focus on the page", async () => {
    const registered = browser("default", "granted");
    const content = pageBeneath();
    await draw();
    expect(permissions()).toContain(copy.alerts.off);
    await press(ops.page, copy.alerts.turnOn);
    expect(registered).toEqual(["/sw.js"]);
    expect(ops.given).toEqual([SUBSCRIBED]);
    expect(ops.page.textContent).toBe("");
    expect(document.body.textContent).toContain(copy.alerts.on);
    expect(document.activeElement).toBe(content);
    content.remove();
  });

  it("say so where the browser refuses them, focus on the page, and give nothing to the API", async () => {
    browser("default", "denied");
    const content = pageBeneath();
    await draw();
    buttonOf(ops.page, copy.alerts.turnOn)?.focus();
    await press(ops.page, copy.alerts.turnOn);
    expect(permissions()).toBe(copy.alerts.blocked);
    expect(buttonOf(ops.page, copy.alerts.turnOn)).toBeUndefined();
    expect(document.activeElement).toBe(content);
    expect(ops.given).toEqual([]);
    content.remove();
  });

  it("can be asked for again where the browser's question was closed unanswered, focus staying on the button", async () => {
    browser("default", "default");
    const content = pageBeneath();
    await draw();
    buttonOf(ops.page, copy.alerts.turnOn)?.focus();
    await press(ops.page, copy.alerts.turnOn);
    expect(permissions()).toContain(copy.alerts.off);
    expect(document.activeElement).toBe(buttonOf(ops.page, copy.alerts.turnOn));
    content.remove();
  });

  it("can be tried again where the API did not take them", async () => {
    browser("default", "granted");
    ops.takes = false;
    await draw();
    await press(ops.page, copy.alerts.turnOn);
    expect(permissions()).toContain(copy.alerts.failed);
    ops.takes = true;
    await press(ops.page, copy.alerts.turnOn);
    expect(ops.given).toHaveLength(2);
    expect(ops.page.textContent).toBe("");
  });

  it("are not mentioned to someone whose phones never ring, where we can send none, or where long refused", async () => {
    browser("default");
    ops.alerts = { ...NOTHING_WAITING, rings: false };
    await draw();
    expect(ops.page.textContent).toBe("");
    ops.leave();
    ops = openConsole();
    browser("default");
    ops.alerts = { ...NOTHING_WAITING, push_key: null };
    await draw();
    expect(ops.page.textContent).toBe("");
    ops.leave();
    ops = openConsole();
    browser("denied");
    await draw();
    expect(ops.page.textContent).toBe("");
  });

  it("stand beneath the priority messages, each a line of its own", async () => {
    browser("default");
    ops.alerts = { ...NOTHING_WAITING, priority: [KNOWN], waiting: 1 };
    await draw();
    const lines = [...ops.page.querySelectorAll('[role="status"]')].map((line) => line.textContent);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain(copy.why.asked_for_person);
    expect(lines[1]).toContain(copy.alerts.off);
  });
});
