// A visit's block (packages/ui/VisitBlock.tsx): one button or link that holds all its words, gives back what was pressed,
// and says how it stands in words, in a half hour's width too.

import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { VisitBlock } from "../../packages/ui/VisitBlock.tsx";

type Props = ComponentProps<typeof VisitBlock>;

const draw = (some: Partial<Props> = {}) =>
  renderToStaticMarkup(
    createElement(VisitBlock, {
      look: "service",
      size: "board",
      title: "Vikram S.",
      lines: ["12:00 pm · Service visit"],
      onOpen: () => undefined,
      ...some,
    }),
  );

const state = (words: string) => ({ words, tone: "error" as const });

describe("a visit's block", () => {
  it("is one button around every word, found by its data and named whole", () => {
    const markup = draw({
      data: { "data-appointment": "a1" },
      label: "Vikram S., 12:00 pm, Late",
      state: state("Late"),
    });
    expect(markup).toMatch(/^<button [^>]*>.*Vikram S\..*Late.*12:00 pm.*Service visit.*<\/button>$/);
    expect(markup.replace(/<[^>]+>/g, "")).toContain("12:00 pm · Service visit");
    expect(markup.match(/<(button|a)\b/g)).toHaveLength(1);
    expect(markup).toContain('data-appointment="a1"');
    expect(markup).toContain('aria-label="Vikram S., 12:00 pm, Late"');
  });

  it("is set back alike when it is over, whatever its kind", () => {
    expect(draw({ look: "fit", done: true })).toBe(draw({ look: "service", done: true }));
    expect(draw({ look: "fit" })).not.toBe(draw({ look: "service" }));
  });

  it("is one link where it opens a page, and neither where it opens nothing", () => {
    expect(draw({ to: "/jobs/a", onOpen: undefined })).toMatch(/^<a [^>]*href="\/jobs\/a"/);
    expect(draw({ onOpen: undefined })).toMatch(/^<span /);
  });

  it("writes in a half hour's width the states whose words fit it, and leaves the rest to its name", () => {
    for (const words of ["Late", "Under way", "Not done"])
      expect(draw({ narrow: true, state: state(words) })).toContain(`>${words}<`);
    for (const words of ["Arrived", "Move proposed"])
      expect(draw({ narrow: true, state: state(words) })).not.toContain(words);
  });
});
