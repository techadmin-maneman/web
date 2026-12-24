// What the call library's own item says of the site (docs/decisions/0454-the-call-library.md): how it works, the
// patches, visits, aftercare and the guides, in order. A line the Words page may change is held by its key, in double
// braces, so the words last published take its place as the item is made (src/domain/calls/library-site.ts); any other
// is held as it reads. No price is in it: the comparison's costs and what the guides say of cost are left out.
// src/config/library.json is this, written by scripts/build/generate-words.ts.

import * as guides from "../../site/src/content/guides.ts";
import * as hairSystems from "../../site/src/content/hair-systems.ts";
import * as service from "../../site/src/content/service.ts";
import { aftercarePolicy } from "../../site/src/content/site/aftercare.ts";
import * as home from "../../site/src/content/site/home.ts";
import { wordsCatalogue } from "./words-catalogue.ts";

export interface LibrarySection {
  readonly title: string;
  readonly lines: readonly string[];
}

const MODULES: Readonly<Record<string, unknown>> = { home, guides, hairSystems, service };
const KEYS: ReadonlySet<string> = new Set(wordsCatalogue().map((line) => line.key));

/** The line at a place in the copy, "home/hero.title": its key where the Words page may change it, else its words. */
function at(place: string): string {
  if (KEYS.has(`site:${place}`)) return `{{site:${place}}}`;
  const [module = "", path = ""] = place.split("/");
  const found = path
    .split(".")
    .reduce<unknown>((value, step) => (value as Readonly<Record<string, unknown>>)[step], MODULES[module]);
  if (typeof found === "boolean") return found ? "Yes" : "No";
  if (typeof found !== "string") throw new Error(`the site's copy has no words at ${place}`);
  return found;
}

const each = <T>(list: readonly T[] | undefined, line: (item: T, index: number) => string | string[]): string[] =>
  (list ?? []).flatMap((item, index) => line(item, index));
/** A question's place and its answer's, on one line. */
const asked = (place: string) => (_: unknown, index: number) =>
  `${at(`${place}.${String(index)}.q`)} ${at(`${place}.${String(index)}.a`)}`;

/** A comparison's rows, each column by its name: "Visible result: Transplant 9–12 months; Hair patch The same day". */
const compared = (place: string, table: { readonly columns: readonly string[]; readonly rows: readonly unknown[] }) =>
  each(table.rows, (_, row) => {
    const cells = table.columns.map(
      (_column, column) =>
        `${at(`${place}.columns.${String(column)}`)}, ${at(`${place}.rows.${String(row)}.cells.${String(column)}`)}`,
    );
    return `${at(`${place}.rows.${String(row)}.label`)}: ${cells.join("; ")}`;
  });

const COST = /\bcosts?\b/i;

function homeSections(): LibrarySection[] {
  const { comparison, howItWorks, faq } = home;
  const costRow = comparison.rows.findIndex((row) => COST.test(row.label));
  const rows = compared("home/comparison", comparison).filter((_, row) => row !== costRow);
  return [
    { title: "What it is", lines: [at("home/whatItIs.body"), at("home/whatItIs.statement")] },
    {
      title: "How it works",
      lines: each(howItWorks.steps, (_, index) => {
        const step = `home/howItWorks.steps.${String(index)}`;
        return `${at(`${step}.title`)}: ${at(`${step}.body`)} ${at(`${step}.meta`)}`;
      }),
    },
    {
      title: "Hair loss we fit",
      lines: [`${at("home/norwood.intro")} ${at("home/norwood.label")}`],
    },
    { title: "Beside a transplant and medication", lines: rows },
    { title: "The guarantee", lines: [at("home/guarantee.text")] },
    {
      // The areas are the item's own section, read from the pincodes served.
      title: "Questions",
      lines: each(faq.items, (item, index) => ("cities" in item ? [] : asked("home/faq.items")(item, index))),
    },
  ];
}

function patchSections(): LibrarySection[] {
  const { rows } = home.range;
  const { labels, everyOne } = hairSystems.hairSystemPage.details;
  const detail = (place: string, name: string) =>
    `${at(`hairSystems/hairSystemPage.details.labels.${name}`)}: ${at(`${place}.${name}`)}`;
  const range = {
    title: "The four hair patches",
    lines: [
      at("home/range.intro"),
      ...each(Object.keys(everyOne), (name) => detail("hairSystems/hairSystemPage.details.everyOne", name)),
    ],
  };
  const own = hairSystems.hairSystems.map((patch, index) => {
    const place = `hairSystems/hairSystems.${String(index)}`;
    return {
      title: `Mane Man ${patch.name}`,
      lines: [
        at(`${place}.lead`),
        ...each(rows, (_, row) => {
          const range = `home/range.rows.${String(row)}`;
          return `${at(`${range}.label`)}: ${at(`${range}.cells.${String(index)}`)}`;
        }),
        ...each(
          Object.keys(labels).filter((name) => name in patch.details),
          (name) => detail(`${place}.details`, name),
        ),
        ...each(
          patch.chooseIf,
          (_, line) => `${at("hairSystems/hairSystemPage.chooseIf")}: ${at(`${place}.chooseIf.${String(line)}`)}`,
        ),
        ...each(patch.questions, asked(`${place}.questions`)),
      ],
    };
  });
  return [range, ...own];
}

function guideSections(): LibrarySection[] {
  return guides.guides.flatMap((guide, index) => {
    if (!guide.publish || COST.test(guide.title)) return [];
    const place = `guides/guides.${String(index)}`;
    const sections = guide.sections.flatMap((section, number) => {
      if (COST.test(section.heading)) return [];
      const here = `${place}.sections.${String(number)}`;
      return [
        ...each(section.paragraphs, (_, line) => at(`${here}.paragraphs.${String(line)}`)),
        ...(section.compare === undefined ? [] : compared(`${here}.compare`, section.compare)),
      ];
    });
    return [{ title: guide.title, lines: [...sections, ...each(guide.questions, asked(`${place}.questions`))] }];
  });
}

const aftercare = (): LibrarySection[] =>
  aftercarePolicy.sections.map(({ heading, blocks }) => ({
    title: `Aftercare: ${heading}`,
    lines: blocks.flatMap((block) => ("text" in block && typeof block.text === "string" ? [block.text] : [])),
  }));

/** Each line once: the pages say a few of the same things, word for word. */
function saidOnce(sections: readonly LibrarySection[]): LibrarySection[] {
  const words = new Map(wordsCatalogue().map((line) => [`{{${line.key}}}`, line.text]));
  const said = new Set<string>();
  return sections.flatMap(({ title, lines }) => {
    const kept = lines.filter((line) => {
      const read = line.replace(/\{\{[^}]+\}\}/g, (key) => words.get(key) ?? key);
      return !said.has(read) && said.add(read);
    });
    return kept.length === 0 ? [] : [{ title, lines: kept }];
  });
}

export const libraryCatalogue = (): LibrarySection[] =>
  saidOnce([...homeSections(), ...patchSections(), ...aftercare(), ...guideSections()]);

/** The catalogue as src/config/library.json holds it. */
export const libraryFile = (): string => `${JSON.stringify(libraryCatalogue(), null, 2)}\n`;
