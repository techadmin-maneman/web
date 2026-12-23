import { beforeEach, describe, expect, it } from "vitest";
import { focusHead } from "../../apps/ops/src/flows/focus-head.ts";

const frame = () => new Promise((done) => requestAnimationFrame(done));
const drawnAgain = () => new Promise((done) => setTimeout(done));
const byId = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`no ${id}`);
  return found;
};

describe("the keyboard on a flow's page", () => {
  beforeEach(() => {
    document.body.innerHTML = '<h1>After the demo</h1><button id="pressed"></button><button id="other"></button>';
    byId("pressed").focus();
  });

  it("goes to the heading once what was pressed leaves, frames after the answer", async () => {
    focusHead();
    await frame();
    await frame();
    expect(document.activeElement).toBe(byId("pressed"));
    byId("pressed").remove();
    await drawnAgain();
    expect(document.activeElement).toBe(document.querySelector("h1"));
  });

  it("goes there at once where what was pressed has left by then", async () => {
    focusHead();
    byId("pressed").remove();
    await frame();
    await frame();
    expect(document.activeElement).toBe(document.querySelector("h1"));
  });

  it.each(["keydown", "pointerdown"])("stays where the person took it: %s", async (press) => {
    focusHead();
    await frame();
    await frame();
    document.dispatchEvent(new Event(press));
    byId("other").focus();
    byId("other").remove();
    await drawnAgain();
    expect(document.activeElement).toBe(document.body);
  });
});
