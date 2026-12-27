// A card to choose and a card to tick (packages/ui/ChoiceCard.tsx, ticks.tsx): the browser's own radio or box holds
// the choice, the words name it, the dot stands where the look puts it, and a picture is ticked rather than dotted.

import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChoiceCard } from "../../packages/ui/ChoiceCard.tsx";
import { Checkbox } from "../../packages/ui/Field.tsx";

function drawn(markup: string): HTMLLabelElement {
  const page = document.createElement("div");
  page.innerHTML = markup;
  const label = page.querySelector("label");
  if (label === null) throw new Error("no card");
  return label;
}

const card = (props: Partial<ComponentProps<typeof ChoiceCard>>) =>
  drawn(
    renderToStaticMarkup(
      createElement(ChoiceCard, {
        name: "service",
        checked: false,
        onChange: () => undefined,
        children: createElement("b", null, "Service visit"),
        ...props,
      }),
    ),
  );

const order = (label: HTMLElement) => [...label.children].map((each) => each.tagName);

describe("a card to choose", () => {
  it("is a radio named by the card's words, its dot last, or first with `lead`", () => {
    expect(card({}).control).toHaveProperty("type", "radio");
    expect(card({}).textContent).toBe("Service visit");
    expect(order(card({}))).toEqual(["INPUT", "B", "SPAN"]);
    expect(order(card({ look: "lead" }))).toEqual(["INPUT", "SPAN", "B"]);
  });

  it("marks the dot chosen with the radio", () => {
    expect(card({ checked: true }).lastElementChild?.className).toMatch(/dotChosen/);
    expect(card({}).lastElementChild?.className).not.toMatch(/dotChosen/);
  });

  it("stands a picture over its words with a tick and no dot, and is a plain card with none", () => {
    const pictured = card({ look: "picture", picture: createElement("img", { src: "side.jpg", alt: "" }) });
    expect(order(pictured)).toEqual(["INPUT", "SPAN", "B"]);
    expect(pictured.querySelector("img + span svg")).not.toBeNull();
    expect(order(card({ look: "picture" }))).toEqual(["INPUT", "B"]);
  });
});

describe("a card to tick", () => {
  it("is a box named by its words and by what stands at its end", () => {
    const label = drawn(renderToStaticMarkup(createElement(Checkbox, { card: true, label: "Wash", end: "Rs. 500" })));
    expect(label.control).toHaveProperty("type", "checkbox");
    expect([...label.children].map((each) => each.textContent)).toEqual(["", "Wash", "Rs. 500"]);
  });
});
