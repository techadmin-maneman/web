// A short list beside its marks (packages/ui/NumberedSteps.tsx): in its order where it is numbered and in none where it
// is not, each line drawn, its title and its picture with it.

import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { NumberedSteps } from "../../packages/ui/NumberedSteps.tsx";
import { StepTile } from "../../packages/ui/StepTile.tsx";

const drawn = (props: ComponentProps<typeof NumberedSteps>) => {
  const page = document.createElement("div");
  page.innerHTML = renderToStaticMarkup(createElement(NumberedSteps, props));
  return page;
};
const marks = (page: Element) => [...page.querySelectorAll("li > [aria-hidden]")].map((each) => each.textContent);

it("counts its lines, two that say the same included", () => {
  const page = drawn({ steps: ["Wash", "Dry", "Wash"] });
  expect([...page.querySelectorAll("li p")].map((each) => each.textContent)).toEqual(["Wash", "Dry", "Wash"]);
  expect(marks(page)).toEqual(["1", "2", "3"]);
});

it("is a list in order only where it is numbered, and always a list to a screen reader", () => {
  expect(drawn({ steps: ["Wash"] }).querySelector('ol[role="list"]')).not.toBeNull();
  for (const mark of ["dot", "tick"] as const) {
    const page = drawn({ steps: ["Wash"], mark });
    expect(page.querySelector('ul[role="list"]')).not.toBeNull();
    expect(page.querySelector("ol")).toBeNull();
    expect(marks(page)).toEqual([""]);
  }
});

it("has a line's title over its words, and its picture beneath them", () => {
  const picture = createElement("img", { src: "/stand", alt: "On its stand" });
  const page = drawn({ items: [{ title: "Dry", text: "Overnight.", picture }, { text: "Wear." }] });
  const [first, second] = page.querySelectorAll("li");
  expect(first?.textContent).toBe("1DryOvernight.");
  expect(first?.querySelector("p + p + div img")?.getAttribute("alt")).toBe("On its stand");
  expect(second?.querySelectorAll("p, img")).toHaveLength(1);
});

it("draws a step on its own with its number, where it has one, out of what is read", () => {
  const picture = createElement("img", { src: "/demo", alt: "At a table" });
  const props = { title: "Demo at home", text: "We come to you.", note: "Free" };
  const tile = (number?: string) =>
    renderToStaticMarkup(createElement(StepTile, { ...props, ...(number !== undefined && { number }) }, picture));
  expect(tile("01")).toMatch(/^<li.*<span[^>]* aria-hidden="true">01<\/span><h3[^>]*>Demo at home<\/h3>.*<img[^>]*>/);
  expect(tile()).not.toContain("<span");
});
