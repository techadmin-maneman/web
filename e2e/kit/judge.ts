// What the picture run asks of the library's samples beyond "the same as the picture kept", which a sample drawn wrongly
// from its first day would pass: a sample shows the state it is named for, and nothing in it is cut or spills.

import type { Page } from "@playwright/test";

type Place = readonly [x: number, y: number, width: number, height: number];

/** A sample's box, or one button of a row of them, as the page is pictured. */
interface Box {
  /** "RowOpener: Pressed", and the ground where it is not the page's own. */
  readonly name: string;
  readonly part: string;
  readonly ground: string;
  /** Whether a mouse or the keyboard makes the state. */
  readonly forced: boolean;
  /** Whether the state is the keyboard's, so that what shows it is a ring. */
  readonly ringed: boolean;
  /** Whether nothing in it can be used. */
  readonly off: boolean;
  readonly place: Place;
}

/** Room about a box that its part may draw in: a ring round a control, a shadow. */
const AROUND = 3;

/** A control that cannot be used, by the browser or by its word alone; one at work says that it is busy. */
const CANNOT = ':is(:disabled, [aria-disabled="true"]):not([aria-busy="true"])';

/** So many pixels, each this far off in one colour, or at this contrast with what stood there. */
type Change = Readonly<{ pixels: number; colour: number } | { pixels: number; contrast: number }>;

/**
 * What makes a box differ from another, or from itself without its state. The browser smooths a round edge or an icon a
 * little differently each time: up to 55 pixels of a box, ten of them strongly. The smallest real change, a sort's arrow,
 * is 16 strong; a pale ground is a weak one, and wide.
 */
const DIFFERS: readonly Change[] = [
  { pixels: 13, colour: 32 },
  { pixels: 100, colour: 3 },
];

/** A ring is thin, so a pale one is not made up for by its length: WCAG asks 3 to 1 of it against the same place without. */
const RING_DIFFERS: readonly Change[] = [{ pixels: 40, contrast: 3 }];

/** Each sample's box on each ground, moved to begin on a whole pixel. */
function boxes(page: Page): Promise<Box[]> {
  return page.locator("[data-library]").evaluate(
    (library, { around, cannot }) => {
      const found: Box[] = [];
      const add = (box: Element, part: string, state: string, on: string, force: string | undefined, off: boolean) => {
        const { left, top, width, height } = box.getBoundingClientRect();
        const at = [left + window.scrollX, top + window.scrollY].map((edge) => Math.max(0, Math.round(edge) - around));
        const size = [width, height].map((side) => Math.ceil(side) + around * 2);
        const place = [at[0] ?? 0, at[1] ?? 0, size[0] ?? 0, size[1] ?? 0] as const;
        found.push({
          name: `${part}: ${state}${on === "page" ? "" : ` (${on})`}`,
          part,
          ground: on,
          forced: force !== undefined,
          ringed: force === "focus-visible",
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
          const marked = box.querySelector<HTMLElement>("[data-force]")?.dataset.force;
          if (buttons.length === 0) add(box, part, state, on, marked, off);
          for (const button of buttons) {
            const { force } = button.dataset;
            const its = force ?? (button.ariaBusy === "true" ? "busy" : button.matches(cannot) ? "disabled" : "rest");
            add(button, `${part}, ${state}`, its, on, force, its === "disabled");
          }
        }
      }
      return found;
    },
    { around: AROUND, cannot: CANNOT },
  );
}

/** A box of one picture held against a box of the same size in another, or in the same one. */
interface Pair {
  readonly one: readonly [picture: number, place: Place];
  readonly other: readonly [picture: number, place: Place];
  readonly changes: readonly Change[];
}

/** Which pairs look the same: none of the changes asked for is there. */
function alike(page: Page, pictures: readonly Buffer[], pairs: readonly Pair[]): Promise<boolean[]> {
  return page.evaluate(
    async ({ taken, asked }) => {
      const pens = await Promise.all(
        taken.map(async (base64) => {
          const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
          const drawn = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
          const pen = new OffscreenCanvas(drawn.width, drawn.height).getContext("2d", { willReadFrequently: true });
          pen?.drawImage(drawn, 0, 0);
          return pen;
        }),
      );
      const read = ([picture, place]: Pair["one"]) => {
        const pen = pens[picture];
        if (!pen) throw new Error("the browser gives no canvas to read the picture with");
        return pen.getImageData(...place).data;
      };
      const light = (level = 0) => (level <= 10 ? level / 3294.6 : ((level / 255 + 0.055) / 1.055) ** 2.4);
      const luminance = (of: Uint8ClampedArray, at: number) =>
        0.2126 * light(of[at]) + 0.7152 * light(of[at + 1]) + 0.0722 * light(of[at + 2]) + 0.05;
      return asked.map((pair) => {
        const [one, other] = [read(pair.one), read(pair.other)];
        const off = (at: number) => [0, 1, 2].map((c) => Math.abs((one[at + c] ?? 0) - (other[at + c] ?? 0)));
        return pair.changes.every((change) => {
          let differ = 0;
          for (let at = 0; at < one.length && differ < change.pixels; at += 4) {
            const most = Math.max(...off(at));
            if (most === 0) continue;
            if ("colour" in change) differ += most >= change.colour ? 1 : 0;
            else {
              const [dark = 1, pale = 1] = [luminance(one, at), luminance(other, at)].sort((a, b) => a - b);
              differ += pale / dark >= change.contrast ? 1 : 0;
            }
          }
          return differ < change.pixels;
        });
      });
    },
    { taken: pictures.map((picture) => picture.toString("base64")), asked: pairs },
  );
}

const sameSize = (one: Box, other: Box) => one.place[2] === other.place[2] && one.place[3] === other.place[3];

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
  const pictures = [forced, stilled, await shot()];
  const [WITH, WITHOUT, USABLE] = [0, 1, 2] as const;
  const asked: (Pair & { readonly line: string })[] = [];
  for (const [at, box] of all.entries()) {
    const { name, part, ground, place } = box;
    const one = [WITHOUT, place] as const;
    const line = `${name} = without it`;
    if (box.forced) {
      asked.push({ line, one, other: [WITH, place], changes: box.ringed ? RING_DIFFERS : DIFFERS });
      continue;
    }
    if (box.off) asked.push({ line, one, other: [USABLE, place], changes: DIFFERS });
    for (const other of all.slice(at + 1)) {
      if (other.forced || other.part !== part || other.ground !== ground || !sameSize(box, other)) continue;
      const named = `${name} = ${other.name.slice(part.length + 2)}`;
      asked.push({ line: named, one, other: [WITHOUT, other.place], changes: DIFFERS });
    }
  }
  const same = await alike(page, pictures, asked);
  return asked.filter((_, at) => same[at]).map(({ line }) => line);
}

/** Whether what has opened puts the keyboard on a button and draws no ring there that can be seen. */
export async function ringUnseen(page: Page): Promise<boolean> {
  const on = await page.evaluate((around) => {
    const control = document.activeElement;
    if (!(control instanceof HTMLElement) || !control.matches(":is(button, a):focus-visible")) return null;
    // Its shadow at rest is no ring. Nothing is told that the keyboard leaves it for a moment, or it might close.
    const moves = ["blur", "focusout", "focus", "focusin"];
    const hush = (event: Event) => {
      event.stopImmediatePropagation();
    };
    for (const move of moves) window.addEventListener(move, hush, true);
    control.blur();
    const shadow = getComputedStyle(control).boxShadow;
    control.focus({ preventScroll: true });
    for (const move of moves) window.removeEventListener(move, hush, true);
    const { left, top, width, height } = control.getBoundingClientRect();
    control.setAttribute("data-ringed", "");
    const at = [left, top].map((edge) => Math.max(0, Math.floor(edge) - around));
    const place = [at[0] ?? 0, at[1] ?? 0, Math.ceil(width) + around * 2, Math.ceil(height) + around * 2] as const;
    return { place, shadow, back: control.matches(":focus-visible") };
  }, AROUND);
  if (on === null) return false;
  if (!on.back) throw new Error("the keyboard did not come back to what opened");
  const { place, shadow } = on;
  const shot = () => page.screenshot({ animations: "disabled", caret: "hide", scale: "css" });
  const ringed = await shot();
  const bare = await page.addStyleTag({
    content: `[data-ringed] { outline: none !important; box-shadow: ${shadow} !important; }
      [data-ringed]::before, [data-ringed]::after { outline: none !important; box-shadow: none !important; }`,
  });
  const without = await shot();
  await bare.evaluate((style) => {
    style.parentNode?.removeChild(style);
  });
  const [unseen = false] = await alike(
    page,
    [ringed, without],
    [{ one: [0, place], other: [1, place], changes: RING_DIFFERS }],
  );
  return unseen;
}

/** The pills drawn wider than their own words ask: a pill stands beside others, and is never a page wide. */
export function stretched(page: Page): Promise<string[]> {
  return page.locator('[data-state="As a pill"] > div').evaluateAll((samples: HTMLElement[]) =>
    samples.flatMap((sample) => {
      let pill = sample.querySelector<HTMLElement>("button, input, select");
      while (pill && pill !== sample && parseFloat(getComputedStyle(pill).borderTopWidth) === 0)
        pill = pill.parentElement;
      const part = sample.closest<HTMLElement>("[data-part]")?.dataset.part ?? "";
      if (!pill || pill === sample) return [`${part}: As a pill: no edge is found`];
      const drawn = pill.getBoundingClientRect().width;
      const before = pill.style.width;
      pill.style.width = "max-content";
      const own = pill.getBoundingClientRect().width;
      pill.style.width = before;
      return drawn > own + 1
        ? [`${part}: As a pill: ${String(Math.round(drawn))} px wide, its words ask ${String(Math.round(own))}`]
        : [];
    }),
  );
}

/** What stands over a box's end, or opens beneath it, past the box: a lock, a cross, a spinner, a list of suggestions. */
export function strayed(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll("[data-state] input, [data-state] select")].flatMap((box) => {
      const edge = box.getBoundingClientRect();
      if (edge.width <= 60 || !box.checkVisibility()) return [];
      const past = [...(box.parentElement?.children ?? [])].some((mark) => {
        const { left, right, width } = mark.getBoundingClientRect();
        if (mark === box || width <= 2 || getComputedStyle(mark).position !== "absolute") return false;
        return left < edge.left - 1 || right > edge.right + 1;
      });
      if (!past) return [];
      const part = box.closest<HTMLElement>("[data-part]")?.dataset.part ?? "";
      return [`${part}: ${box.closest<HTMLElement>("[data-state]")?.dataset.state ?? ""}: a mark stands past its box`];
    }),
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
        // Said to a screen reader alone, in a box a pixel wide: nobody sees where its words would run to.
        if (holder.getBoundingClientRect().width <= 1) continue;
        const range = document.createRange();
        range.selectNodeContents(text);
        // A line that scrolls sideways and fades at its ends says that there is more, where it stands in the window itself.
        let line: Element | null = holder;
        while (
          line !== null &&
          !(getComputedStyle(line).overflowX === "auto" && getComputedStyle(line).maskImage !== "none")
        )
          line = line.parentElement;
        const at = line?.getBoundingClientRect();
        if (at !== undefined && at.left >= -1 && at.right <= whole + 1) continue;
        // Words cut on purpose end where their own box does: a file's name at its middle (packages/ui/FilePick.tsx), the
        // small copy of a screen's title at its end (packages/ui/ScreenHead.tsx).
        const drawn = holder.matches("[data-cut-middle], [data-cut-end]") ? holder : range;
        let lines = [...drawn.getClientRects()].filter(({ width }) => width > 1);
        if (lines.some(({ left, right }) => left < -1 || right > whole + 1)) {
          found.add(`${named(holder)}"${said.slice(0, 30)}" runs past the window`);
        }
        for (let box: Element | null = holder; box !== null && box !== root.parentElement; box = box.parentElement) {
          const { overflowX, overflowY, textOverflow } = getComputedStyle(box);
          if (overflowX === "visible" && overflowY === "visible") continue;
          const edge = box.getBoundingClientRect();
          // Words for a screen reader alone stand in a box of a pixel; dots say that there is more.
          if (edge.width <= 2 || edge.height <= 2) break;
          // What is scrolled to is not cut: the lines of a long body past its sheet's or its drawer's fold.
          if (["auto", "scroll"].includes(overflowY)) {
            lines = lines.filter(({ top, bottom }) => top >= edge.top && bottom <= edge.bottom);
          }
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

/** How wide each control of the page that opens something stands, by its name: not one in the panel that has opened. */
export async function widths(page: Page): Promise<ReadonlyMap<string, readonly number[]>> {
  const all = await page.locator("[data-library] [aria-expanded]").evaluateAll((controls) =>
    controls
      .filter((control) => control.checkVisibility() && control.closest("dialog[open], :popover-open") === null)
      .map((control) => {
        const name = control.ariaLabel ?? control.closest("label")?.textContent ?? control.textContent;
        return [name.trim(), Math.round(control.getBoundingClientRect().width)] as const;
      }),
  );
  const named = new Map<string, number[]>();
  for (const [name, width] of all) named.set(name, [...(named.get(name) ?? []), width]);
  return named;
}
