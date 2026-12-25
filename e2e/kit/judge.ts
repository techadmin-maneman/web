// What the picture run asks of the library's samples beyond "the same as the picture kept", which a sample drawn wrongly
// from its first day would pass: a sample shows the state it is named for, and nothing in it is cut or spills.

import type { Page } from "@playwright/test";

/** A sample's box, or one button of a row of them, as the page is pictured. */
interface Box {
  /** "RowOpener: Pressed", and the ground where it is not the page's own. */
  readonly name: string;
  readonly part: string;
  readonly ground: string;
  /** Whether a mouse or the keyboard makes the state. */
  readonly forced: boolean;
  /** Whether nothing in it can be used. */
  readonly off: boolean;
  readonly place: readonly [x: number, y: number, width: number, height: number];
}

/** Room about a box that its part may draw in: a ring round a control, a shadow. */
const AROUND = 3;

/** A control that cannot be used, by the browser or by its word alone; one at work says that it is busy. */
const CANNOT = ':is(:disabled, [aria-disabled="true"]):not([aria-busy="true"])';

/** So many pixels, each this far off in one colour. */
interface Change {
  readonly pixels: number;
  readonly colour: number;
}

/**
 * What makes a box differ from another, or from itself without its state. The browser smooths a round edge or an icon a
 * little differently each time: up to 55 pixels of a box, four of them strongly. The smallest real change, a sort's arrow,
 * is 16 strong; a pale ground is a weak one, and wide.
 */
const DIFFERS: readonly Change[] = [
  { pixels: 10, colour: 32 },
  { pixels: 100, colour: 3 },
];

/** Each sample's box on each ground, moved to begin on a whole pixel. */
function boxes(page: Page): Promise<Box[]> {
  return page.locator("[data-library]").evaluate(
    (library, { around, cannot }) => {
      const found: Box[] = [];
      const add = (box: Element, part: string, state: string, on: string, forced: boolean, off: boolean) => {
        const { left, top, width, height } = box.getBoundingClientRect();
        const at = [left + window.scrollX, top + window.scrollY].map((edge) => Math.max(0, Math.round(edge) - around));
        const size = [width, height].map((side) => Math.ceil(side) + around * 2);
        const place = [at[0] ?? 0, at[1] ?? 0, size[0] ?? 0, size[1] ?? 0] as const;
        found.push({
          name: `${part}: ${state}${on === "page" ? "" : ` (${on})`}`,
          part,
          ground: on,
          forced,
          off,
          place,
        });
      };
      for (const sample of library.querySelectorAll<HTMLElement>("[data-state]")) {
        const part = sample.closest<HTMLElement>("[data-part]")?.dataset.part ?? "";
        const state = sample.dataset.state ?? "";
        for (const box of sample.querySelectorAll<HTMLElement>(":scope > div")) {
          const past = (box.getBoundingClientRect().top + window.scrollY) % 1;
          if (past > 0.01) box.style.marginTop = `${String(1 - past)}px`;
          const on = box.dataset.ground ?? "page";
          const each = box.querySelectorAll<HTMLElement>("[data-each] > *, [data-each] > div > *");
          const buttons = [...each].filter((one) => one.matches("button"));
          const controls = [...box.querySelectorAll("button, input, select, textarea")];
          const off = controls.length > 0 && controls.every((control) => control.matches(cannot));
          if (buttons.length === 0) add(box, part, state, on, box.querySelector("[data-force]") !== null, off);
          for (const button of buttons) {
            const { force } = button.dataset;
            const its = force ?? (button.ariaBusy === "true" ? "busy" : button.matches(cannot) ? "disabled" : "rest");
            add(button, `${part}, ${state}`, its, on, force !== undefined, its === "disabled");
          }
        }
      }
      return found;
    },
    { around: AROUND, cannot: CANNOT },
  );
}

/**
 * The samples that do not show their state: one a mouse or the keyboard makes, or one that cannot be used, drawn as it is
 * without it; and any two others of a part, on one ground, drawn alike. `still` turns every forced state off.
 */
export async function unshown(page: Page, still: () => Promise<void>): Promise<string[]> {
  // A photograph is smoothed anew wherever it stands, over more of a box than a state's own look.
  await page.addStyleTag({ content: "[data-library] img { visibility: hidden !important; }" });
  const all = await boxes(page);
  const shot = () => page.screenshot({ fullPage: true, animations: "disabled", caret: "hide", scale: "css" });
  const forced = await shot();
  await still();
  const stilled = await shot();
  // Beside the one at rest it may differ by its words or its choice alone, so it is held to itself made usable.
  await page.locator(`[data-library] ${CANNOT}`).evaluateAll((controls) => {
    for (const control of controls) {
      control.removeAttribute("disabled");
      control.removeAttribute("aria-disabled");
    }
  });
  const pictures = [forced, stilled, await shot()].map((picture) => picture.toString("base64"));
  return page.evaluate(
    async ({ pictures: taken, all: each, changes }) => {
      const read = async (base64: string) => {
        const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
        const drawn = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const pen = new OffscreenCanvas(drawn.width, drawn.height).getContext("2d", { willReadFrequently: true });
        if (pen === null) throw new Error("the browser gives no canvas to read the picture with");
        pen.drawImage(drawn, 0, 0);
        return (box: Box) => pen.getImageData(...box.place).data;
      };
      const same = (one: Uint8ClampedArray, other: Uint8ClampedArray) =>
        changes.every(({ pixels, colour }) => {
          let differ = 0;
          for (let at = 0; at < one.length && differ < pixels; at += 4) {
            if ([0, 1, 2].some((c) => Math.abs((one[at + c] ?? 0) - (other[at + c] ?? 0)) >= colour)) differ += 1;
          }
          return differ < pixels;
        });
      const [withState, without, usable] = await Promise.all(taken.map(read));
      if (withState === undefined || without === undefined || usable === undefined) {
        throw new Error("three pictures are read");
      }
      const alone = each
        .filter(
          (box) => (box.forced && same(withState(box), without(box))) || (box.off && same(without(box), usable(box))),
        )
        .map(({ name }) => `${name} = without it`);
      const others = each.filter(({ forced: byMouse }) => !byMouse).map((box) => ({ ...box, picture: without(box) }));
      const pairs = others.flatMap((one, at) =>
        others
          .slice(at + 1)
          .filter(
            ({ part, ground, picture }) =>
              part === one.part && ground === one.ground && picture.length === one.picture.length,
          )
          .filter((other) => same(one.picture, other.picture))
          .map((other) => `${one.name} = ${other.name.slice(one.part.length + 2)}`),
      );
      return [...alone, ...pairs];
    },
    { pictures, all, changes: DIFFERS },
  );
}

/**
 * The samples with words or a box past what holds them: "SideNav: Open: "Clients" is cut". `within` picks what is read:
 * the samples of a group, or what has opened.
 */
export function spilt(page: Page, within: string): Promise<string[]> {
  return page.evaluate((selector) => {
    const found = new Set<string>();
    const whole = document.documentElement.clientWidth;
    const named = (box: Element) => {
      const sample = box.closest<HTMLElement>("[data-state]");
      const part = box.closest<HTMLElement>("[data-part]");
      return sample === null || part === null ? "" : `${part.dataset.part ?? ""}: ${sample.dataset.state ?? ""}: `;
    };
    for (const root of document.querySelectorAll(selector)) {
      if (!root.checkVisibility()) continue;
      const words = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let text = words.nextNode(); text !== null; text = words.nextNode()) {
        const said = text.textContent?.trim() ?? "";
        const holder = text.parentElement;
        if (said === "" || !holder?.checkVisibility({ visibilityProperty: true })) continue;
        const range = document.createRange();
        range.selectNodeContents(text);
        const lines = [...range.getClientRects()].filter(({ width }) => width > 1);
        if (lines.some(({ left, right }) => left < -1 || right > whole + 1)) {
          found.add(`${named(holder)}"${said.slice(0, 30)}" runs past the window`);
        }
        for (let box: Element | null = holder; box !== null && box !== root.parentElement; box = box.parentElement) {
          const { overflowX, overflowY, textOverflow } = getComputedStyle(box);
          if (overflowX === "visible" && overflowY === "visible") continue;
          const edge = box.getBoundingClientRect();
          // Words for a screen reader alone stand in a box of a pixel; dots say that there is more.
          if (edge.width <= 2 || edge.height <= 2) break;
          const over = lines.some(
            ({ left, right, top, bottom }) =>
              (overflowX !== "visible" &&
                textOverflow !== "ellipsis" &&
                (left < edge.left - 1 || right > edge.right + 1)) ||
              // A line's own box is taller than its letters.
              (overflowY !== "visible" &&
                (top < edge.top - (bottom - top) / 4 || bottom > edge.bottom + (bottom - top) / 4)),
          );
          if (over) found.add(`${named(holder)}"${said.slice(0, 30)}" is cut`);
        }
      }
    }
    return [...found];
  }, within);
}

/** How wide each control that opens something stands, by its name and by the thing it opens. */
export async function widths(page: Page): Promise<ReadonlyMap<string, readonly number[]>> {
  const all = await page.locator("[data-library] [aria-expanded]").evaluateAll((controls) =>
    controls
      .filter((control) => control.checkVisibility())
      .map((control) => {
        const name = control.ariaLabel ?? control.closest("label")?.textContent ?? control.textContent;
        return [name.trim(), Math.round(control.getBoundingClientRect().width)] as const;
      }),
  );
  const named = new Map<string, number[]>();
  for (const [name, width] of all) named.set(name, [...(named.get(name) ?? []), width]);
  return named;
}
