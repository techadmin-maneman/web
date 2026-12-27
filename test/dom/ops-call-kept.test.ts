// What is kept from one AI call beside its score (apps/ops/src/calls/): a note, and a caller to test its kind with, neither
// of them a verdict. Every person and word is made up.

import { act } from "react";
import { describe, expect, it } from "vitest";
import { calls } from "../../apps/ops/src/content/calls.ts";
import { alertSaid, ARJUN, plain, press, top, type } from "./ops-call-fixtures.ts";
import { callPage } from "./ops-call-page.ts";
import { review, server } from "./ops-call-server.ts";

const copy = calls.page;
const view = callPage();
const { show, score } = view;

describe("what is kept from a call", () => {
  it("adds a note, which leaves the call where it is", async () => {
    await show();
    await press(copy.note.title);
    await press(copy.note.title);
    expect(top().textContent).toContain(copy.errors.note);
    type("Ring in the evening.");
    await press(copy.note.title);
    expect(score()).toContain("Ring in the evening.Neha, today, 4:32 pm");
    expect(plain(view.actions.textContent)).toBe("2 of 3Agree and next");
  });

  it("says at its box why a caller tells of the person, and keeps one that does not", async () => {
    await show();
    await press(copy.keep.title);
    type("Has to ask at home");
    type("You are Rohan.", 1);
    type("It offers Sunday.", 2);
    await press(copy.keep.add);
    expect(top().textContent).toContain(copy.errors.person);
    type("You have two minutes.", 1);
    await press(copy.keep.add);
    expect(document.querySelector("dialog")).toBeNull();
    expect(document.body.textContent).toContain(copy.keep.done);
  });

  it("leaves the keyboard in the box typed in, while others are still empty", async () => {
    await show();
    await press(copy.keep.title);
    await press(copy.keep.add);
    const boxes = [...top().querySelectorAll<HTMLElement>("input, textarea")];
    expect(boxes.indexOf(document.activeElement as HTMLElement)).toBe(0);
    for (const at of [0, 2]) {
      act(() => {
        boxes[at]?.focus();
      });
      type("Has", at);
      type("Has to", at);
      expect(boxes.indexOf(document.activeElement as HTMLElement)).toBe(at);
    }
  });

  it("tells what somebody agreed with while a test caller was kept, and can still be agreed with", async () => {
    await show();
    await press(copy.keep.title);
    type("Has to ask at home");
    type("You have two minutes.", 1);
    type("It offers Sunday.", 2);
    server.first = () => {
      review({ what: "agreed" }, ARJUN);
    };
    await press(copy.keep.add);
    expect(document.querySelector("dialog")).toBeNull();
    expect(alertSaid()).toContain("Arjun agreed with this score");
    await press(copy.agree);
    expect([window.location.pathname, server.call.reviews]).toEqual(["/calls/c-2", 2]);
  });
});
