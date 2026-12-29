// A second tap does nothing on what has come there since the first (packages/ui/second-tap.ts), and ordinary work, however
// quick, all counts. In any order, against the rule written out: ./ui-second-tap-random.test.ts. A question at an open
// drawer's foot: ./ui-question-early.test.ts. On the screens: e2e/tech/job.e2e.ts, e2e/ops/referrals.e2e.ts.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { refuseSecondTaps } from "../../packages/ui/second-tap.ts";
import { READ } from "../../packages/ui/standing.ts";
import { down, layOut, lift, press, says, tap, wait, startAfresh } from "./spots.ts";

let pressed: string[];
/** What a press does, by the words of what is pressed. */
let does: Record<string, () => void>;

/** Draws the page's inside: a part's place is its `data-at`. */
const draw = (html: string) => {
  document.body.innerHTML = html;
};
const BUTTON = 'data-at="20 700 350 48"';
const foot = (words: string, more = "") => `<button ${BUTTON} ${more}>${words}</button>`;
const part = (selector: string) => {
  const found = document.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`No ${selector}`);
  return found;
};
/** On the foot's button. */
const X = 200;
const Y = 720;

beforeAll(refuseSecondTaps);
beforeEach(() => {
  vi.useFakeTimers();
  layOut();
  pressed = [];
  does = {};
  document.body.addEventListener("click", heard);
});
afterEach(async () => {
  await startAfresh();
  document.body.removeEventListener("click", heard);
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.useRealTimers();
});
function heard({ target }: Event): void {
  const words = target instanceof Element ? (target.closest("button, input")?.textContent ?? "") : "";
  if (words === "") return;
  pressed.push(words);
  does[words]?.();
}

describe("what has come where the last press was made", () => {
  const COMES: readonly (readonly [string, string, () => void])[] = [
    ["a page's button, as the panel over it goes", "Start", () => { draw(foot("Start")); }], // prettier-ignore
    [
      "a panel's button, over what was pressed",
      "Start",
      () => { part("main").insertAdjacentHTML("beforeend", `<dialog open>${foot("Start")}</dialog>`); }, // prettier-ignore
    ],
    ["the same button, saying something else", "Start", () => { part("button").textContent = "Start"; }], // prettier-ignore
  ];
  it.each(COMES)("takes no second tap: %s", async (_, comes, change) => {
    for (const ms of [0, 60, 150, 300, 450]) {
      draw(`<main>${foot("Not yet")}</main>`);
      does = { "Not yet": change };
      await tap(X, Y);
      await wait(ms);
      await tap(X + 6, Y - 8);
      expect(pressed, `${String(ms)} ms after`).toEqual(["Not yet"]);
      await wait(520);
      await tap(X, Y);
      expect(pressed).toEqual(["Not yet", comes]);
      pressed = [];
      await wait(600);
    }
  });

  it("counts half a second from when it came, however long after the press", async () => {
    draw(foot("At the door"));
    await tap(X, Y);
    await wait(3000);
    draw("<p>Loading</p>");
    await wait(2000);
    draw(foot("Start"));
    await wait(400);
    await tap(X, Y);
    expect(pressed).toEqual(["At the door"]);
  });

  it("takes no tap on the next row, moved up into the last one's place", async () => {
    const row = (name: string, top: number) =>
      `<li id="${name}"><button data-at="20 ${String(top)} 90 44">Release</button></li>`;
    draw(`<ul>${row("one", 100)}${row("two", 150)}</ul>`);
    const freed: string[] = [];
    document.body.addEventListener("click", ({ target }) => {
      if (target instanceof Element) freed.push(target.closest("li")?.id ?? "");
    });
    await tap(60, 125);
    await wait(700);
    part("#one").remove();
    part("#two button").dataset.at = "20 100 90 44";
    await wait(200);
    await tap(60, 125);
    expect(freed).toEqual(["one"]);
    await wait(500);
    await tap(60, 125);
    expect(freed).toEqual(["one", "two"]);
  });

  it("takes no tap on a step's Next, once its h1 or its h2 is another", async () => {
    for (const level of ["h1", "h2"]) {
      draw(`<main><h1>Consultation</h1><${level}>Wash the scalp</${level}>${foot("Next task")}</main>`);
      does = { "Next task": () => (part(`${level}:last-of-type`).textContent = "Cut the patch") };
      if (level === "h1") part("h1").remove();
      await tap(X, Y);
      await wait(150);
      await tap(X, Y);
      expect(pressed, level).toEqual(["Next task"]);
      pressed = [];
      await wait(600);
    }
  });

  it("takes no tap on what was sent and answered between the two, taken or refused", async () => {
    draw(foot("Resend"));
    does = { Resend: () => { part("button").setAttribute("aria-busy", "true"); } }; // prettier-ignore
    await tap(X, Y);
    await wait(200);
    part("button").removeAttribute("aria-busy");
    await wait(100);
    await tap(X, Y);
    expect(pressed).toEqual(["Resend"]);
    await wait(520);
    await tap(X, Y);
    expect(pressed).toEqual(["Resend", "Resend"]);
  });

  it("lets no burst through, though a tap of it lands on bare ground beside", async () => {
    draw(foot("Not yet"));
    does = { "Not yet": () => { draw(foot("Start")); } }; // prettier-ignore
    await tap(X, 702);
    for (const y of [702, 690, 702, 702, 690, 702, 702]) {
      await wait(180);
      await tap(X, y);
    }
    expect(pressed).toEqual(["Not yet"]);
  });

  it("takes no tap on a drawer's button still on its way across", async () => {
    draw(foot("Open"));
    await tap(X, Y);
    draw(`<dialog open><button data-at="20 1000 350 48">Send</button></dialog>`);
    // By its styles alone, so nothing says that it moves.
    let top = 1000;
    vi.spyOn(Element.prototype, "getAttribute").mockImplementation(function (this: Element, name: string) {
      const value = this.attributes.getNamedItem(name)?.value ?? null;
      return name === "data-at" && this.textContent === "Send" ? `20 ${String(top)} 350 48` : value;
    });
    for (top = 1000; top > 700; top -= 30) await wait(17);
    await tap(X, Y);
    await wait(450);
    expect(pressed).toEqual(["Open"]);
    await wait(70);
    await tap(X, Y);
    expect(pressed).toEqual(["Open", "Send"]);
  });

  // The tap beside it counts, there being nothing there; what it was a second of is no older for it.
  it.each([
    ["before the tap beside it", 0],
    ["after it", 1],
  ])("lets no burst through by a tap beside the button, the step or the answer come %s", async (_, at) => {
    draw(`<main><h2>Wash the scalp</h2>${foot("Next task")}</main>`);
    const taps = async (then: () => void) => {
      await tap(X, 702);
      await wait(60);
      if (at === 0) then();
      await wait(70);
      await tap(X, 690);
      await wait(40);
      if (at === 1) then();
      await wait(90);
      await tap(X, 702);
    };
    await taps(() => {
      part("h2").textContent = "Cut the patch";
    });
    expect(pressed).toEqual(["Next task"]);
    await wait(600);
    pressed = [];
    draw(foot("Resend"));
    does = { Resend: () => { part("button").setAttribute("aria-busy", "true"); } }; // prettier-ignore
    await taps(() => {
      part("button").removeAttribute("aria-busy");
    });
    expect(pressed).toEqual(["Resend"]);
    await wait(600);
    await tap(X, 702);
    expect(pressed).toEqual(["Resend", "Resend"]);
  });

  it("takes no tap on a panel on its way since before the first, which was on bare ground", async () => {
    draw("");
    draw(`<dialog open><button data-at="20 1000 350 48">Send</button></dialog>`);
    await wait(100);
    await tap(X, Y);
    await wait(100);
    part("button").setAttribute("data-at", "20 700 350 48");
    await tap(X, Y);
    expect(pressed).toEqual([]);
  });

  it("takes no finger that was down before it came, however long after it is lifted", async () => {
    draw(foot("Take it"));
    await down(X, Y);
    draw(foot("Start"));
    await wait(900);
    await lift(X, Y);
    expect(pressed).toEqual([]);
  });

  it("takes no finger put down on bare ground, lifted on what has come over it", async () => {
    draw('<main data-at="0 0 390 800"></main>');
    await down(X, Y);
    part("main").innerHTML = foot("Start");
    await lift(X, Y);
    expect(pressed).toEqual([]);
  });

  it("takes no finger that came down before it was drawn, on a phone too busy to say so", async () => {
    draw(foot("Not yet"));
    await tap(X, Y);
    const early = performance.now() + 100;
    await wait(700);
    draw(foot("Start"));
    await wait(16);
    await down(X, Y, "touch", early);
    await lift(X, Y);
    expect(pressed).toEqual(["Not yet"]);
  });
});

describe("ordinary work, however quick", () => {
  it("ticks what stands side by side, each once", async () => {
    draw('<button data-at="20 100 34 34">12:00</button><button data-at="54 100 34 34">Four</button>');
    await tap(50, 117);
    await tap(58, 117);
    expect(pressed).toEqual(["12:00", "Four"]);
  });

  it("ticks a row its neighbour's tick has pushed a little, and one anywhere else on the page", async () => {
    draw('<button id="a" data-at="20 100 90 44">Tape</button><button id="b" data-at="20 144 90 44">Glue</button>');
    does = { Tape: () => { part("#b").dataset.at = "20 150 90 44"; } }; // prettier-ignore
    await tap(60, 135);
    await tap(60, 170);
    draw(foot("Not yet") + '<button data-at="20 100 90 44">Glue</button>');
    await tap(X, Y);
    await tap(60, 120);
    expect(pressed).toEqual(["Tape", "Glue", "Not yet", "Glue"]);
  });

  it("ticks what its corner alone brings near, with the page changing", async () => {
    draw(`<button data-at="20 100 90 44">Tape</button><button data-at="137 147 90 44">Glue</button><p></p>`);
    await tap(109, 121);
    part("p").textContent = "Rs. 400";
    await wait(40);
    await tap(138, 148);
    expect(pressed).toEqual(["Tape", "Glue"]);
  });

  it("ticks a third as quickly, pushed by the first one's tick as well", async () => {
    const add = (words: string, top: number) =>
      `<button id="${words}" data-at="20 ${String(top)} 90 30">${words}</button>`;
    draw(add("Tape", 100) + add("Glue", 130) + add("Lace", 160));
    does = {
      Tape: () => {
        part("#Glue").dataset.at = "20 136 90 30";
        part("#Lace").dataset.at = "20 166 90 30";
      },
    };
    await tap(60, 128);
    await wait(120);
    await tap(60, 150);
    await wait(120);
    await tap(60, 180);
    expect(pressed).toEqual(["Tape", "Glue", "Lace"]);
  });

  it("presses one button again and again: its figures, and what it turns, tell it from nothing", async () => {
    draw(`<main><h1>Calls</h1><button aria-label="One more, 1 in all" ${BUTTON}>+</button><h2>12 calls</h2></main>`);
    let count = 1;
    does = {
      "+": () => {
        count += 1;
        part("button").setAttribute("aria-label", `One more, ${String(count)} in all`);
        document.querySelector("h2")?.remove();
        if (count % 2 === 1) part("main").insertAdjacentHTML("beforeend", "<h2>Reading the week</h2>");
      },
    };
    for (let nth = 0; nth < 6; nth += 1) {
      await tap(X, Y);
      await wait(90);
    }
    expect(pressed).toHaveLength(6);
  });

  it.each([
    ["opens and folds a row as its amount comes in", "Adhesive 12", "Adhesive 12 · Rs. 1,240", 2],
    ["takes no tap on a button that comes to cost something", "Cancel", "Cancel and accept charge of Rs. 500", 1],
  ])("%s", async (_, before, after, times) => {
    draw(`<main>${foot(before)}</main>`);
    await tap(X, Y);
    await wait(90);
    part("button").textContent = after;
    await wait(90);
    await tap(X, Y);
    expect(pressed).toHaveLength(times);
  });

  it("presses a label, whose box is pressed with it", async () => {
    draw(`<label ${BUTTON}>Tape<input type="checkbox"></label>`);
    const box = part("input") as HTMLInputElement;
    await tap(X, Y);
    expect(box.checked).toBe(true);
    await tap(X, Y);
    expect(box.checked).toBe(false);
  });

  it("presses what a part inert for its own read holds, as it can be pressed again", async () => {
    draw(`<section>${foot("Tuesday")}</section>`);
    await tap(X, Y);
    part("section").inert = true;
    await wait(300);
    part("section").inert = false;
    await wait(20);
    await tap(X, Y);
    expect(pressed).toEqual(["Tuesday", "Tuesday"]);
  });

  it("presses what a sheet holds as soon as it has been read, and no later", async () => {
    draw(foot("Remove"));
    await tap(X, Y);
    draw(`<dialog open>${foot("Yes")}</dialog>`);
    // Set as React does it, once the sheet is on the page.
    part("dialog").setAttribute("data-unread", "");
    await wait(500);
    READ.set(part("dialog"), performance.now());
    part("dialog").removeAttribute("data-unread");
    await wait(20);
    await tap(X, Y);
    expect(pressed).toEqual(["Remove", "Yes"]);
  });

  it.each([
    ["a key", () => says(document.body, new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))],
    ["a swipe", () => says(document.body, new PointerEvent("pointercancel", { bubbles: true }))],
    ["the wheel", () => says(document.body, new WheelEvent("wheel", { bubbles: true }))],
  ])("presses anywhere at once after %s", async (_, act) => {
    draw(foot("Row"));
    await tap(X, Y);
    draw(foot("Start"));
    await act();
    await tap(X, Y);
    expect(pressed).toEqual(["Row", "Start"]);
  });

  it("gives a mouse 10 px where a finger has 40", async () => {
    for (const [by, taken] of [
      ["mouse", 2],
      ["touch", 1],
      ["pen", 1],
    ] as const) {
      // prettier-ignore
      pressed = [];
      draw(foot("More"));
      await tap(X, 740, by);
      document.body.insertAdjacentHTML("beforeend", '<button data-at="20 752 350 40">Edit</button>');
      await wait(100);
      await tap(X, 756, by);
      expect(pressed, by).toHaveLength(taken);
      await wait(600);
    }
  });

  it("takes a screen reader's press, and the SOS's, on whatever has just come", async () => {
    draw(foot("Not yet"));
    await tap(X, Y);
    draw(foot("Start"));
    part("button").click();
    draw(foot("SOS", "data-at-once"));
    await tap(X, Y);
    expect(pressed).toEqual(["Not yet", "Start", "SOS"]);
  });
});

describe("Enter and Space", () => {
  const form =
    '<form><input id="box"><button type="button" id="no">No</button><button type="button">Add</button></form>';
  /** A question answered No, which hands the keyboard back to a box whose form Enter sends. */
  const asked = () => {
    draw('<button id="no">No</button><form><input id="box"><button type="button">Add</button></form>');
    part("#no").focus();
    does = { No: () => { part("#box").focus(); } }; // prettier-ignore
  };

  it("does nothing, held or pressed again, on what the page has handed the keyboard to", async () => {
    asked();
    await press("Enter");
    for (let nth = 0; nth < 20; nth += 1) {
      await wait(50);
      await press("Enter", true);
    }
    expect(pressed).toEqual(["No"]);
    asked();
    await press("Tab");
    await press("Enter");
    await wait(200);
    await press("Enter");
    expect(pressed).toEqual(["No", "No"]);
    await wait(520);
    await press("Enter");
    expect(pressed).toEqual(["No", "No", "Add"]);
  });

  it("counts on what the person has moved to, on what keeps the keyboard, sent or not, and held", async () => {
    draw(form);
    part("#no").focus();
    await press("Enter");
    await press("Tab");
    part("form button:last-child").focus();
    await press(" ");
    part("form button:last-child").setAttribute("aria-busy", "true");
    await wait(50);
    part("form button:last-child").removeAttribute("aria-busy");
    await wait(50);
    await press(" ");
    await press(" ", true);
    expect(pressed).toEqual(["No", "Add", "Add", "Add"]);
  });

  it("sends no more, held, once what it sent is answered", async () => {
    draw(foot("Resend"));
    part("button").focus();
    await press("Enter");
    part("button").setAttribute("aria-busy", "true");
    await wait(50);
    part("button").removeAttribute("aria-busy");
    await wait(50);
    await press("Enter", true);
    expect(pressed).toEqual(["Resend"]);
  });

  it("never holds back new lines in a box, struck fast or held, though its text is what has been typed", async () => {
    draw("<textarea></textarea>");
    const box = part("textarea") as HTMLTextAreaElement;
    box.focus();
    for (const repeat of [false, false, true, true]) {
      const key = new KeyboardEvent("keydown", { key: "Enter", repeat, bubbles: true, cancelable: true });
      expect(await says(box, key)).toBe(true);
      // As React keeps it (react-dom's own update of a textarea).
      box.defaultValue += "Call before ten\n";
      await wait(50);
    }
  });

  it("never holds back a space typed in a box the keyboard has just come to", async () => {
    asked();
    await press("Enter");
    expect(await says(part("#box"), new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }))).toBe(
      true,
    );
  });
});
