// This device's message alerts, On and Off beneath the theme (apps/ops/src/frame/Account.tsx;
// docs/decisions/0412-message-alerts-beside-the-theme.md): the one in force pressed, kept in the browser, and the
// banner gone for good once either was chosen.

import { createElement, Fragment } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { shell } from "../../apps/ops/src/content/shell.ts";
import { useAlertsChoice } from "../../apps/ops/src/frame/Account.tsx";
import { MessageBanner } from "../../apps/ops/src/frame/MessageBanner.tsx";
import {
  browser,
  buttonOf,
  ENDPOINT,
  NOTHING_WAITING,
  openConsole,
  press,
  SUBSCRIBED,
  type Console,
} from "./ops-alerts-fixtures.ts";

const { on, off } = shell.account.alerts;
const said = shell.messages.alerts;

let ops: Console;

/** The choice as either place draws it, the banner over it. */
function Both() {
  const choice = useAlertsChoice();
  return createElement(
    Fragment,
    null,
    createElement(MessageBanner),
    choice !== null && createElement("div", null, choice.buttons, choice.note),
  );
}

/** Whether the browser still takes pushes for us. */
const subscribedHere = async (): Promise<boolean> => {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return ((await registration?.pushManager.getSubscription()) ?? null) !== null;
};
const draw = () => ops.draw(createElement(Both));
const pressed = (name: string) =>
  [...ops.page.querySelectorAll("button")].find((each) => each.textContent === name)?.getAttribute("aria-pressed");
const choose = async (name: string) => {
  const button = [...ops.page.querySelectorAll("button")].find((each) => each.textContent === name);
  button?.setAttribute("aria-label", `choose ${name}`);
  await press(ops.page, `choose ${name}`);
  button?.removeAttribute("aria-label");
};
/** The console opened again in the same browser, which keeps what was chosen. */
const again = () => {
  const kept = localStorage.getItem("mm-ops-alerts") ?? "";
  ops.leave();
  localStorage.setItem("mm-ops-alerts", kept);
  ops = openConsole();
};

beforeEach(() => {
  ops = openConsole();
});

afterEach(() => {
  ops.leave();
});

describe("message alerts on this device", () => {
  it("are turned off: the API and the browser let the device go, and it stays off as the console opens again", async () => {
    browser("granted", "granted", { subscribed: true });
    await draw();
    expect(pressed(on)).toBe("true");
    await choose(off);
    expect(ops.dropped).toEqual([{ endpoint: ENDPOINT }]);
    expect([pressed(on), pressed(off)]).toEqual(["false", "true"]);
    expect(await subscribedHere()).toBe(false);

    again();
    browser("granted");
    await draw();
    expect(pressed(off)).toBe("true");
    expect(ops.given).toEqual([]);
    expect(buttonOf(ops.page, said.turnOn)).toBeUndefined();
  });

  it("are off whatever the API answers, as the next push finds the address gone", async () => {
    browser("granted", "granted", { subscribed: true });
    ops.takes = false;
    await draw();
    await choose(off);
    expect(pressed(off)).toBe("true");
  });

  it("are turned on from there, and said to be on", async () => {
    browser("default", "granted");
    await draw();
    expect(pressed(off)).toBe("true");
    await choose(on);
    expect(ops.given).toEqual([SUBSCRIBED]);
    expect(pressed(on)).toBe("true");
    expect(buttonOf(ops.page, said.turnOn)).toBeUndefined();
  });

  it("are asked about by the banner until someone has chosen, Off too", async () => {
    browser("default");
    await draw();
    expect(buttonOf(ops.page, said.turnOn)).toBeDefined();
    await choose(off);
    expect(buttonOf(ops.page, said.turnOn)).toBeUndefined();
    again();
    browser("default");
    await draw();
    expect(buttonOf(ops.page, said.turnOn)).toBeUndefined();
  });

  it("are said to have stopped where they were turned on and the browser has since let go of them", async () => {
    browser("default", "granted");
    await draw();
    await choose(on);
    again();
    browser("default");
    await draw();
    expect(buttonOf(ops.page, said.turnOn)).toBeDefined();
  });

  it("stay off where the page is closed before the API answers", async () => {
    browser("granted", "granted", { subscribed: true });
    ops.hangs = true;
    await draw();
    await choose(off);
    expect(localStorage.getItem("mm-ops-alerts")).toBe("off");
    // The device rings no more, though nobody told the API of it.
    expect(await subscribedHere()).toBe(false);
  });

  it("are said to be blocked beneath them where the browser blocks them, and once as it is asked", async () => {
    browser("denied");
    await draw();
    expect(ops.page.textContent.split(said.blocked)).toHaveLength(2);
    await choose(on);
    expect(ops.page.textContent.split(said.blocked)).toHaveLength(2);
    expect(pressed(off)).toBe("true");
  });

  it("are not offered to someone whose phones never ring", async () => {
    browser("default");
    ops.alerts = { ...NOTHING_WAITING, rings: false };
    await draw();
    expect(ops.page.textContent).toBe("");
  });
});
