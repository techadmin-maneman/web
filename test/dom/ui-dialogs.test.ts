// The apps' modal parts (packages/ui): a sheet that rises from the foot of the
// column, a dialog that opens a panel over the page, and a panel headed by its
// title and its count. Each is one native <dialog> or <section>, labelled by
// its heading, as every sheet and dialog of the three apps was before, each
// written three times over.

import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Dialog } from "../../packages/ui/Dialog.tsx";
import { Panel } from "../../packages/ui/Panel.tsx";
import { Sheet, SheetPanel } from "../../packages/ui/Sheet.tsx";

const css = (name: string) => readFileSync(`packages/ui/${name}`, "utf8");

describe("a sheet", () => {
  const nothing = () => undefined;
  const sheet = (props: Partial<{ held: boolean; onBack: () => void; foot: string }> = {}) =>
    renderToStaticMarkup(
      createElement(Sheet, { title: "Move the visit", closeLabel: "Close", onClose: nothing, ...props, children: "x" }),
    );

  it("is a dialog named by its title, with one cross, read out and not shown", () => {
    const named = /^<dialog[^>]* aria-labelledby="([^"]+)"/.exec(sheet())?.[1] ?? "none";
    expect(sheet()).toMatch(new RegExp(`<h2[^>]* id="${named}"[^>]*>Move the visit</h2>`));
    expect(sheet().match(/aria-label="Close"/g)).toHaveLength(1);
    expect(sheet()).not.toContain(">Close<");
  });

  it("is named by its own heading where it draws one", () => {
    const own = renderToStaticMarkup(
      createElement(Sheet, { labelledBy: "title", children: createElement("h2", { id: "title" }) }),
    );
    expect(own).toMatch(/^<dialog[^>]* aria-labelledby="title"/);
    expect(own).not.toContain("<button");
  });

  it("draws Back only for a step in, and its foot only where it has one", () => {
    expect(sheet()).not.toContain('aria-label="Back"');
    expect(sheet({ onBack: nothing })).toContain('aria-label="Back"');
    expect(sheet({ foot: "Next" })).toContain(">Next</div>");
  });

  it("holds its cross and its Back while it is held", () => {
    expect(sheet({ held: true, onBack: nothing }).match(/<button[^>]* disabled=""/g)).toHaveLength(2);
  });

  it("slides for all but someone who asked for less motion", () => {
    // The guard is the base stylesheet's, for every animation in the apps.
    expect(css("base.css")).toMatch(
      /prefers-reduced-motion: reduce[\s\S]*animation: var\(--less-motion, none\) !important/,
    );
    expect(css("panel-head.module.css")).toMatch(/\[data-leaving\] \{\s*--less-motion: var\(--fade-out\)/);
  });

  it("sits at the foot of the column, over a dark thin enough to keep the page in sight", () => {
    expect(css("sheet.module.css")).toMatch(/inset: auto 0 0;/);
    expect(css("panel-head.module.css")).toMatch(/::backdrop \{\s*background: var\(--scrim\)/);
  });
});

describe("a dialog", () => {
  const markup = renderToStaticMarkup(
    createElement(Dialog, {
      labelledBy: "drawer",
      className: "panel",
      canClose: true,
      onDismiss: () => undefined,
      children: "x",
    }),
  );

  it("is a dialog named by its heading, which takes the keyboard itself as it opens", () => {
    expect(markup).toMatch(/^<dialog[^>]* aria-labelledby="drawer"/);
    expect(markup).toContain('tabindex="-1"');
    expect(markup).toContain('class="panel"');
  });

  it("is a card, as a sheet's panel and a panel on the page are, so a quiet button in it is the darker grey", () => {
    const shownBy = [
      markup,
      renderToStaticMarkup(createElement(SheetPanel, { children: "x" })),
      renderToStaticMarkup(createElement(Panel, { titleId: "title", title: "Title", children: "x" })),
    ];
    for (const shown of shownBy) expect(shown).toContain('data-ground="card"');
  });
});

describe("a panel", () => {
  const markup = renderToStaticMarkup(
    createElement(Panel, {
      titleId: "grievances",
      title: "Grievances",
      count: 3,
      children: createElement("p", null, "x"),
    }),
  );

  it("is a section named by its title", () => {
    expect(markup).toMatch(/^<section[^>]* aria-labelledby="grievances"/);
    expect(markup).toMatch(/<h2[^>]* id="grievances"[^>]*>Grievances<\/h2>/);
  });

  it("says how many it holds beside its title", () => {
    expect(markup).toMatch(/<\/h2>\u00a0<span[^>]*>3<\/span>/);
  });

  it("says its count beside its title and not in it, or at the head's end where its page titles it", () => {
    expect(markup).toMatch(/Grievances<\/h2>\u00a0<span class="[^"]*many[^"]*">3<\/span>/);
    const hidden = { titleId: "all", title: "All", titleHidden: true, count: 3, children: "x" };
    const named = renderToStaticMarkup(createElement(Panel, { ...hidden, actions: "Add" }));
    expect(named).toMatch(/All<\/h2><\/span><span class="[^"]*count[^"]*">3<\/span>/);
    expect(renderToStaticMarkup(createElement(Panel, hidden))).not.toContain(">3<");
  });

  it("folded, is closed until it is opened, its head saying how many", () => {
    const folded = { folded: true as const, titleId: "gone", title: "Retired", count: 2, line: "No longer stocked" };
    const drawn = renderToStaticMarkup(createElement(Panel, { ...folded, children: createElement("p", null, "x") }));
    expect(drawn).toMatch(/^<section[^>]* aria-labelledby="gone"[^>]*><details><summary/);
    expect(drawn).toMatch(/<summary.*>2<.*No longer stocked.*<\/summary><p>x<\/p><\/details>/);
    // The head is named by all its words, so what is read aloud is not "Retired2".
    expect(drawn).toMatch(/Retired<\/h2>\u00a0<span[^>]*>2</);
  });

  it("draws no count when it has none to give", () => {
    const bare = renderToStaticMarkup(createElement(Panel, { titleId: "t", title: "Settings", children: "x" }));
    expect(bare).toMatch(/Settings<\/h2><\/span><\/div>/);
  });
});
