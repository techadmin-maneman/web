// A list's row (packages/ui/ListRow.tsx): what pressing it opens and the one arrow that says so, an amount at its end,
// its bars while it is on its way, a time or a person's initials before the words, and an action beside it. What a
// screen reader is told is held here.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ARROW_OUT, GLYPHS } from "../../packages/brand/icons.ts";
import { Initials } from "../../packages/ui/Initials.tsx";
import { ListRow, ListRows } from "../../packages/ui/ListRow.tsx";
import { NEW_TAB } from "../../packages/ui/words.ts";

const classOf = (markup: string) => /class="([^"]*)"/.exec(markup)?.[1] ?? "";

describe("a list's row", () => {
  const row = (props: Partial<Parameters<typeof ListRow>[0]>) =>
    renderToStaticMarkup(createElement(ListRow, { title: "Address to confirm", meta: "Kunal Shah", ...props }));

  it("opens a page as a link, or something in place as a button, or is words alone", () => {
    expect(row({ to: "/tasks" })).toMatch(/^<li><a [^>]*href="\/tasks"/);
    expect(row({ onClick: () => undefined })).toMatch(/^<li><button type="button"/);
    expect(row({})).toMatch(/^<li><div /);
  });

  it("opens a page elsewhere in a new tab, or downloads a file in place", () => {
    expect(row({ href: "https://wa.me/1" })).toMatch(/^<li><a [^>]*target="_blank" rel="noopener"/);
    const download = row({ href: "/api/me/export.html", download: true });
    expect(download).toMatch(/^<li><a [^>]*href="\/api\/me\/export.html" download=""/);
    expect(download).not.toContain("target=");
  });

  it("draws one arrow for what a press does: a chevron here, an arrow out for another site, none for words alone", () => {
    const arrows = (markup: string) => [...markup.matchAll(/<path d="([^"]+)"/g)].map(([, d]) => d);
    expect(arrows(row({ to: "/tasks" }))).toEqual([GLYPHS.chevron]);
    expect(arrows(row({ onClick: () => undefined }))).toEqual([GLYPHS.chevron]);
    expect(arrows(row({ onClick: () => undefined, opened: false }))).toEqual([GLYPHS.chevron]);
    expect(arrows(row({ to: "/tasks", chevron: false }))).toEqual([]);
    expect(arrows(row({}))).toEqual([]);
    const elsewhere = row({ href: "https://wa.me/1", chevron: true });
    expect(arrows(elsewhere)).toEqual([ARROW_OUT]);
    expect(elsewhere).toContain(NEW_TAB);
    // A document's PDF, which the row's own call opens in a tab.
    expect(arrows(row({ onClick: () => undefined, leaves: true }))).toEqual([ARROW_OUT]);
  });

  it("starts with its arrow where it unfolds, and ends with it where it opens", () => {
    const arrowFirst = (markup: string) => markup.indexOf("<svg") < markup.indexOf("Address to confirm");
    expect(arrowFirst(row({ onClick: () => undefined, opened: true }))).toBe(true);
    expect(arrowFirst(row({ onClick: () => undefined }))).toBe(false);
  });

  it("sets an amount at its end larger than a day or a state", () => {
    const looks = (props: Partial<Parameters<typeof ListRow>[0]>) => /<span class="([^"]+)">Rs/.exec(row(props))?.[1];
    expect(looks({ end: "Rs. 2,000", endTone: "plain" })).not.toBe(
      looks({ end: "Rs. 2,000", endTone: "plain", endFigure: false }),
    );
    expect(looks({ end: "Rs. 2,000", endFigure: true })).not.toBe(looks({ end: "Rs. 2,000" }));
  });

  it("is bars while what it lists is on its way: unread, and nothing to press", () => {
    const waiting = row({ waiting: true, onClick: () => undefined });
    expect(waiting).toMatch(/^<li aria-hidden="true">/);
    expect(waiting).not.toMatch(/<button|<a |Address to confirm/);
  });

  it("says that what its press does is on its way, of its button alone", () => {
    expect(row({ onClick: () => undefined, busy: true })).toMatch(/^<li><button [^>]*aria-busy="true"/);
    expect(row({ onClick: () => undefined })).not.toContain("aria-busy");
  });

  it("says a link's row is the current one, as a button's", () => {
    expect(row({ to: "/tasks", current: true })).toContain('aria-current="true"');
    expect(row({ onClick: () => undefined, current: true })).toContain('aria-current="true"');
  });

  it("says the step a list is at, and draws its row as any other", () => {
    for (const way of [{ to: "/tasks" }, { onClick: () => undefined }]) {
      const at = row({ ...way, current: "step" });
      expect(at).toContain('aria-current="true"');
      expect(classOf(at)).toBe(classOf(row(way)));
      expect(classOf(at)).not.toBe(classOf(row({ ...way, current: true })));
    }
  });

  it("reads as what it is, who it is about, and its one figure", () => {
    const markup = row({ end: "Today", onClick: () => undefined });
    expect(
      markup
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    ).toBe("Address to confirm Kunal Shah Today");
  });

  it("carries a rule in its tone, and none where nothing presses", () => {
    const none = classOf(row({}).replace(/^<li>/, ""));
    const late = classOf(row({ rule: "error" }).replace(/^<li>/, ""));
    const today = classOf(row({ rule: "attention" }).replace(/^<li>/, ""));
    expect(late.split(" ")).toHaveLength(none.split(" ").length + 1);
    expect(late).not.toBe(today);
  });

  it("leads with a time in a column of its own, before what it is", () => {
    const markup = row({ lead: "11:30 am", end: "Late" });
    expect(markup.indexOf("11:30 am")).toBeLessThan(markup.indexOf("Address to confirm"));
    expect(markup).toMatch(/<span class="[^"]+">11:30 am<\/span>/);
  });

  it("draws a person's initials before the words, unread, and says which row is open beside the list", () => {
    const markup = row({
      mark: createElement(Initials, { name: "Kunal Shah", small: true }),
      onClick: () => undefined,
      current: true,
    });
    expect(markup).toMatch(/<button type="button" class="[^"]+" aria-current="true">/);
    expect(markup.indexOf(">KS<")).toBeLessThan(markup.indexOf("Address to confirm"));
    expect(row({ onClick: () => undefined })).not.toContain("aria-current");
  });

  it("sets its one action beside the row, outside what pressing the row opens", () => {
    const markup = row({ to: "/clients/1", action: createElement("button", { type: "button" }, "Assign") });
    expect(markup).toMatch(/^<li class="[^"]+"><a [^>]*href="\/clients\/1"[^>]*>.*<\/a><span class="[^"]+"><button/);
    expect(row({ to: "/clients/1" })).toMatch(/^<li><a /);
  });

  it("lists its rows under one name", () => {
    expect(
      renderToStaticMarkup(
        createElement(ListRows, {
          label: "Tasks",
          children: createElement(ListRow, { title: "Address to confirm" }),
        }),
      ),
    ).toMatch(/^<ul class="[^"]*" aria-label="Tasks"><li>/);
  });
});
