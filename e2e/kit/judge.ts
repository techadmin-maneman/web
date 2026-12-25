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

/** A ring is thin, so a pale one is not made up for by its length: it is seen strongly or not at all. */
const RING_DIFFERS: readonly Change[] = [{ pixels: 40, colour: 32 }];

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
      return asked.map((pair) => {
        const [one, other] = [read(pair.one), read(pair.other)];
        return pair.changes.every(({ pixels, colour }) => {
          let differ = 0;
          for (let at = 0; at < one.length && differ < pixels; at += 4) {
            if ([0, 1, 2].some((c) => Math.abs((one[at + c] ?? 0) - (other[at + c] ?? 0)) >= colour)) differ += 1;
          }
          return differ < pixels;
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
  const place = await page.evaluate((around): Place | null => {
    const on = document.activeElement;
    if (!on?.matches(":is(button, a):focus-visible")) return null;
    const { left, top, width, height } = on.getBoundingClientRect();
    on.setAttribute("data-ringed", "");
    const at = [left, top].map((edge) => Math.max(0, Math.floor(edge) - around));
    return [at[0] ?? 0, at[1] ?? 0, Math.ceil(width) + around * 2, Math.ceil(height) + around * 2];
  }, AROUND);
  if (place === null) return false;
  const shot = () => page.screenshot({ animations: "disabled", caret: "hide", scale: "css" });
  const ringed = await shot();
  const bare = await page.addStyleTag({
    content:
      "[data-ringed], [data-ringed]::before, [data-ringed]::after { outline: none !important; box-shadow: none !important; }",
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
