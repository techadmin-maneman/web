// Both phone apps stand on the shared grey, and a sheet opened from a navy card in either is white: its foot in the grey
// would be a band under a white sheet.

import { readFileSync } from "node:fs";
import { afterEach, expect, it } from "vitest";

afterEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

it.each([
  { app: "app", look: "" },
  { app: "tech", look: "light" },
])("a sheet over a navy card is on white in apps/$app", ({ app, look }) => {
  const style = document.createElement("style");
  style.textContent = ["packages/brand/tokens.css", `apps/${app}/src/styles/look.css`]
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  document.head.append(style);
  document.body.innerHTML = `<div data-look="${look}"><div data-ground="ink"><div data-ground="card"><p></p></div></div></div>`;
  const inSheet = document.querySelector("p");
  if (inSheet === null) throw new Error("no sheet drawn");
  expect(getComputedStyle(inSheet).getPropertyValue("--ui-ground").trim()).toBe("var(--white)");
});

// One rule for the client app's grey: a list on it is a card, and in a card or a white sheet it is ruled, however they stand
// in one another.
const CARD = { corner: "var(--radius-card)", rules: "0", sides: "var(--card-room-x)", ground: "var(--cool-100)" };
const RULED = {
  ...{ corner: "0", rules: "var(--hairline) solid var(--ui-line)", sides: "calc(0 * var(--sp-16))" },
  ground: "var(--white)",
};
it.each([
  ["a grey page", ["page"], CARD],
  ["a card on a grey page", ["page", "card"], RULED],
  ["a white sheet over a grey page", ["page", "card", "card"], RULED],
  ["a grey sheet opened from a white card", ["page", "card", "page"], CARD],
  ["a grey sheet opened from the navy card", ["page", "ink", "page"], CARD],
  ["a card on that sheet", ["page", "ink", "page", "card"], RULED],
  ["a page still white", ["card"], RULED],
])("a list in %s is drawn as its ground says", (_, grounds, look) => {
  const style = document.createElement("style");
  style.textContent = ["packages/brand/tokens.css", "apps/app/src/styles/look.css"]
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  document.head.append(style);
  document.body.innerHTML = grounds.reduceRight(
    (inside, ground) => `<div data-ground="${ground}">${inside}</div>`,
    "<p></p>",
  );
  const list = document.querySelector("p");
  if (list === null) throw new Error("no list drawn");
  // jsdom prints a product without its spaces.
  const drawn = (name: string) => getComputedStyle(list).getPropertyValue(name).trim().replace("0*var", "0 * var");
  expect({
    ...{ corner: drawn("--list-corner"), rules: drawn("--list-edge-block"), sides: drawn("--row-pad-x") },
    ground: drawn("--ui-ground"),
  }).toEqual(look);
  expect(drawn("--ui-text")).toBe("var(--ink-900)");
});

it("a quiet button is white on the client app's grey, and tinted in a row or a foot there, which are white", () => {
  const style = document.createElement("style");
  style.textContent = ["packages/brand/tokens.css", "apps/app/src/styles/look.css"]
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  document.head.append(style);
  document.body.innerHTML = `<div data-ground="page"><b></b><ul><li><i></i></li></ul>
    <div data-panel-foot=""><u></u></div><div data-page-foot=""><s></s></div></div>`;
  const fill = (at: string) => {
    const button = document.querySelector(at);
    return button && getComputedStyle(button).getPropertyValue("--ui-quiet").trim();
  };
  expect(fill("b")).toBe("var(--ui-raised)");
  expect([fill("i"), fill("u"), fill("s")]).toEqual(["var(--ui-tint)", "var(--ui-tint)", "var(--ui-tint)"]);
});

it("a view's track is seen on the client app's grey, and in a white sheet over it", () => {
  const style = document.createElement("style");
  style.textContent = ["packages/brand/tokens.css", "apps/app/src/styles/look.css"]
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  document.head.append(style);
  document.body.innerHTML = `<div data-ground="page"><b></b><div data-ground="card"><i></i></div></div>`;
  const drawn = (at: string) => {
    const view = document.querySelector(at);
    if (view === null) throw new Error("no view drawn");
    return ["--segmented-track", "--segmented-lit"].map((name) => getComputedStyle(view).getPropertyValue(name).trim());
  };
  expect(drawn("b")).toEqual(["var(--ui-pressed)", "var(--ui-raised)"]);
  expect(drawn("i")).toEqual(["var(--ui-tint)", "var(--ui-pressed)"]);
});

it("a block still loading is seen on the client app's grey, and in a card, a row or a foot there, which are white", () => {
  const style = document.createElement("style");
  style.textContent = ["packages/brand/tokens.css", "apps/app/src/styles/look.css"]
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  document.head.append(style);
  document.body.innerHTML = `<div data-ground="page"><b></b><ul><li><i></i></li></ul><div data-panel-foot=""><u></u></div>
    <div data-ground="card"><s></s></div></div>`;
  const drawn = ["b", "i", "u", "s"].map((at) => {
    const block = document.querySelector(at);
    return block && getComputedStyle(block).getPropertyValue("--loading-ground").trim();
  });
  expect(drawn).toEqual(["var(--ui-raised)", "var(--ui-shade)", "var(--ui-shade)", "var(--ui-shade)"]);
});
