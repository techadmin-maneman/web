// Both phone apps stand on white, and so does a sheet opened from a navy card in either: the shared grey is not yet
// theirs, and a sheet's foot in it is a band under a white sheet.

import { readFileSync } from "node:fs";
import { afterEach, expect, it } from "vitest";

afterEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

it.each([
  { app: "app", page: "" },
  { app: "tech", page: 'data-look="light"' },
])("a sheet over a navy card is on the page's white in apps/$app", ({ app, page }) => {
  const style = document.createElement("style");
  style.textContent = ["packages/brand/tokens.css", `apps/${app}/src/styles/look.css`]
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  document.head.append(style);
  document.body.innerHTML = `<div data-ground="ink"><div ${page}><div data-ground="ink"><div data-ground="card"><p></p></div></div></div></div>`;
  const inSheet = document.querySelector("p");
  if (inSheet === null) throw new Error("no sheet drawn");
  expect(getComputedStyle(inSheet).getPropertyValue("--ui-ground").trim()).toBe("var(--white)");
});
