// A device whose browser blocks the message alerts, on Care team (apps/ops/src/care/PhoneAlerts.tsx;
// docs/decisions/0388-every-message-in-the-chat.md): said there as the page opens, and by the banner alone as they are
// turned down, never by both.

import { createElement, Fragment } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PhoneAlerts } from "../../apps/ops/src/care/PhoneAlerts.tsx";
import { shell } from "../../apps/ops/src/content/shell.ts";
import { MessageBanner } from "../../apps/ops/src/frame/MessageBanner.tsx";
import { browser, NOTHING_WAITING, openConsole, press, type Console } from "./ops-alerts-fixtures.ts";

const said = shell.messages.alerts;

let ops: Console;

beforeEach(() => {
  ops = openConsole();
});

afterEach(() => {
  ops.leave();
});

describe("message alerts the browser blocks", () => {
  it("are said to be blocked where the page finds them so", async () => {
    browser("denied");
    await ops.draw(createElement(PhoneAlerts));
    expect(ops.page.textContent).toBe(said.blocked);
  });

  it("are said once as they are turned down, in the banner", async () => {
    browser("default", "denied");
    await ops.draw(createElement(Fragment, null, createElement(MessageBanner), createElement(PhoneAlerts)));
    await press(ops.page, said.turnOn);
    expect(ops.page.textContent).toBe(said.blocked);
  });

  it("are not mentioned where they are on or off, nor to someone whose phones never ring", async () => {
    for (const permission of ["granted", "default"] as const) {
      browser(permission);
      await ops.draw(createElement(PhoneAlerts));
      expect(ops.page.textContent).toBe("");
      ops.leave();
      ops = openConsole();
    }
    ops.alerts = { ...NOTHING_WAITING, rings: false };
    browser("denied");
    await ops.draw(createElement(PhoneAlerts));
    expect(ops.page.textContent).toBe("");
  });
});
