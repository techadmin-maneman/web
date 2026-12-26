// The keyboard once a pressed button has gone, where its screen hands it nowhere (packages/ui/keyboard-kept.ts).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { focusIfLost, isFocusFree } from "../../packages/ui/arrival.ts";
import { keepTheKeyboard } from "../../packages/ui/keyboard-kept.ts";

const PAGE = `
  <main>
    <h1>Profile</h1>
    <section id="devices"><h2 id="on">Signed in on</h2><ul><li id="row"><button id="out">Sign out</button></li></ul></section>
    <button id="other">Log out</button>
  </main>`;

const byId = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`no ${id}`);
  return found;
};

/** Long enough for the page to be drawn, and for the frames a screen is given. */
async function settled(): Promise<void> {
  await new Promise((done) => setTimeout(done));
  for (let frame = 0; frame < 5; frame += 1) await new Promise((done) => requestAnimationFrame(done));
}

describe("the keyboard, once a pressed button has gone", () => {
  let stop: () => void;
  beforeEach(() => {
    // Nothing is laid out here: every heading but one hidden counts as drawn.
    vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
      return (this.closest("[hidden]") === null ? [{}] : []) as unknown as DOMRectList;
    });
    document.body.innerHTML = PAGE;
    stop = keepTheKeyboard();
  });
  afterEach(() => {
    stop();
    vi.restoreAllMocks();
  });

  it("goes to the heading of the part it was in", async () => {
    byId("out").focus();
    byId("row").remove();
    await settled();
    expect(document.activeElement).toBe(byId("on"));
  });

  it("goes there where the browser gives a button pressed no focus", async () => {
    byId("out").click();
    byId("row").remove();
    await settled();
    expect(document.activeElement).toBe(byId("on"));
  });

  it("goes to the page's heading where the part has gone too", async () => {
    byId("out").focus();
    byId("devices").remove();
    await settled();
    expect(document.activeElement).toBe(document.querySelector("h1"));
  });

  it("passes over a heading that is not drawn", async () => {
    byId("on").hidden = true;
    byId("out").focus();
    byId("row").remove();
    await settled();
    expect(document.activeElement).toBe(document.querySelector("h1"));
  });

  it("goes to the heading drawn later, where none is there yet", async () => {
    byId("out").focus();
    document.body.innerHTML = "<main></main>";
    await settled();
    expect(document.activeElement).toBe(document.body);
    document.body.innerHTML = "<main><h1>Visits</h1></main>";
    await settled();
    expect(document.activeElement).toBe(document.querySelector("h1"));
  });

  it("stays in the drawer over the page", async () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<dialog open><h2 id="leave">Leave</h2><div id="line"><button id="back">Take back</button></div></dialog>',
    );
    byId("back").focus();
    byId("line").remove();
    await settled();
    expect(document.activeElement).toBe(byId("leave"));
  });

  it("is left to a screen that hands it on itself", async () => {
    byId("out").focus();
    byId("row").remove();
    requestAnimationFrame(() => {
      byId("other").focus();
    });
    await settled();
    expect(document.activeElement).toBe(byId("other"));
  });

  it("is still handed on by a screen slower than the page", async () => {
    byId("out").focus();
    byId("row").remove();
    await settled();
    expect(document.activeElement).toBe(byId("on"));
    expect(isFocusFree()).toBe(true);
    const title = document.querySelector("h1");
    focusIfLost(title);
    expect(document.activeElement).toBe(title);
    // The screen's own now: nothing takes it from there.
    expect(isFocusFree()).toBe(false);
  });

  it("is left on that heading a moment later, whatever a screen asks then", async () => {
    byId("out").focus();
    byId("row").remove();
    await settled();
    await new Promise((done) => setTimeout(done, 250));
    expect(isFocusFree()).toBe(false);
    focusIfLost(document.querySelector("h1"));
    expect(document.activeElement).toBe(byId("on"));
  });

  it("is not taken from where the person has gone since", async () => {
    byId("out").focus();
    byId("row").remove();
    await settled();
    byId("other").focus();
    focusIfLost(document.querySelector("h1"));
    expect(document.activeElement).toBe(byId("other"));
  });

  it("is left on the page's content by a screen that puts it there", async () => {
    const content = document.querySelector("main") ?? document.body;
    content.tabIndex = -1;
    byId("out").focus();
    byId("row").remove();
    content.focus();
    await settled();
    expect(document.activeElement).toBe(content);
  });

  it("is left alone where the person has pressed elsewhere since", async () => {
    byId("out").focus();
    document.dispatchEvent(new Event("pointerdown"));
    byId("row").remove();
    await settled();
    expect(document.activeElement).toBe(document.body);
  });

  it("stays on a button that stays", async () => {
    byId("other").focus();
    byId("row").remove();
    await settled();
    expect(document.activeElement).toBe(byId("other"));
  });
});
