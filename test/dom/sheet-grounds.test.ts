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
