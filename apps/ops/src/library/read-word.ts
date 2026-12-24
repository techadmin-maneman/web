// The text of a Word file, read in the browser (docs/decisions/0454-the-call-library.md): a .docx is a zip, whose parts
// the platform can inflate and parse by itself, so no library is loaded for it.

import { Unreadable, type ReadText, type WordPart } from "./unreadable.ts";

const ENTRY = 0x02014b50;
const END = 0x06054b50;
/** The end record without its comment, and the longest comment it may carry. */
const END_SIZE = 22;
const LONGEST_COMMENT = 0xffff;
/** Far past any document's words: a small file made to grow without end is damaged. */
const INFLATED_AT_MOST = 40 * 1024 * 1024;
/** The part with the words, numbered by some programs, and those around them: a page's top and foot. */
const WORDS = /^word\/document\d*\.xml$/;
const AROUND = /^word\/(?:header|footer)\d*\.xml$/;
/** What a tracked change took out, or moved from here: neither its words nor its marks are the file's any more. */
const GONE: ReadonlySet<string> = new Set(["w:del", "w:moveFrom"]);

async function inflated(part: Uint8Array<ArrayBuffer>): Promise<string> {
  const { body } = new Response(part);
  if (body === null) throw new Unreadable("damaged");
  const reader = body.pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.length;
    if (size > INFLATED_AT_MOST) throw new Unreadable("damaged");
    text += decoder.decode(value, { stream: true });
  }
}

/** Each part of the zip by its name, found through its directory, which stands at the file's end. */
function partsOf(bytes: Uint8Array<ArrayBuffer>): ReadonlyMap<string, () => Promise<Element>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - END_SIZE;
  const first = Math.max(0, end - LONGEST_COMMENT);
  while (end >= first && view.getUint32(end, true) !== END) end -= 1;
  if (end < first) throw new Unreadable("damaged");
  const parts = new Map<string, () => Promise<Element>>();
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left -= 1) {
    if (view.getUint32(at, true) !== ENTRY) throw new Unreadable("damaged");
    const [nameSize, extraSize, noteSize] = [28, 30, 32].map((from) => view.getUint16(at + from, true)) as [
      number,
      number,
      number,
    ];
    const local = view.getUint32(at + 42, true);
    const [size, isPlain] = [view.getUint32(at + 20, true), view.getUint16(at + 10, true) === 0];
    parts.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameSize)), async () => {
      const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const part = bytes.slice(from, from + size);
      const xml = isPlain ? new TextDecoder().decode(part) : await inflated(part);
      return new DOMParser().parseFromString(xml, "application/xml").documentElement;
    });
    at += 46 + nameSize + extraSize + noteSize;
  }
  return parts;
}

/** The marks Word's own symbol fonts draw, by their place in the font: a point, a tick, a cross, an arrow. */
const SYMBOLS: Readonly<Record<string, Readonly<Record<number, string>>>> = {
  Symbol: { 0x2d: "−", 0xa3: "≤", 0xae: "→", 0xb0: "°", 0xb1: "±", 0xb3: "≥", 0xb4: "×", 0xb7: "•" },
  Wingdings: { 0x6c: "●", 0x6e: "■", 0x9f: "•", 0xa7: "▪", 0xd8: "➢", 0xe0: "→", 0xfb: "✗", 0xfc: "✓" },
};
/** A mark in a font of its own, by its number: one not known is shown as a mark nobody can read, never left out. */
function symbolOf(node: Element): string {
  const code = Number.parseInt(node.getAttribute("w:char") ?? "", 16);
  // A symbol font's marks are numbered from F000, letters of no language.
  if (code >= 0xf000 && code <= 0xf0ff) return SYMBOLS[node.getAttribute("w:font") ?? ""]?.[code - 0xf000] ?? "\ufffd";
  return code > 0x20 ? String.fromCodePoint(code) : "\ufffd";
}

/**
 * The words under a node, in order. What a change took out is left out, what one moved is given where it went alone, and
 * a drawing's older copy is passed over.
 */
function wordsIn(node: Element): string {
  if (GONE.has(node.nodeName)) return "";
  switch (node.nodeName) {
    case "w:t":
      return node.textContent;
    case "w:tab":
    case "w:ptab":
      return "\t";
    case "w:br":
    case "w:cr":
      return "\n";
    case "w:noBreakHyphen":
      return "-";
    case "w:sym":
      return symbolOf(node);
    case "mc:Fallback":
    case "w:pPr":
      return "";
    default: {
      const words = Array.from(node.children, wordsIn).join("");
      return node.nodeName === "w:p" ? `${words}\n` : words;
    }
  }
}

const hasWords = (part: Element): boolean => /[\p{L}\p{N}]/u.test(wordsIn(part));

type Parts = ReturnType<typeof partsOf>;

/** Each node under one, but what a change took out. */
const nodesIn = (node: Element): readonly Element[] =>
  GONE.has(node.nodeName) ? [] : [node, ...Array.from(node.children).flatMap(nodesIn)];
const childOf = (node: Element | undefined, name: string): Element | undefined =>
  Array.from(node?.children ?? []).find((child) => child.nodeName === name);
const valueOf = (node: Element | undefined): string | null => node?.getAttribute("w:val") ?? null;

/** Whether a list its paragraphs name is numbered, as Word counts one itself: one of points has nothing to lose. */
async function hasNumbers(nodes: readonly Element[], parts: Parts): Promise<boolean> {
  const styled = Array.from((await parts.get("word/styles.xml")?.())?.children ?? []);
  const lists = Array.from((await parts.get("word/numbering.xml")?.())?.children ?? []);
  const named = (name: string, id: string | null) =>
    lists.find((list) => list.nodeName === `w:${name}` && list.getAttribute(`w:${name}Id`) === id);
  const isNumbered = (given: Element): boolean => {
    const list = valueOf(childOf(given, "w:numId"));
    // Nought takes a paragraph out of the list its style puts it in.
    if (list === null || list === "0") return false;
    const kind = named("abstractNum", valueOf(childOf(named("num", list), "w:abstractNumId")));
    const level = valueOf(childOf(given, "w:ilvl")) ?? "0";
    const drawn = Array.from(kind?.children ?? []).find((each) => each.getAttribute("w:ilvl") === level);
    return !["bullet", "none"].includes(valueOf(childOf(drawn, "w:numFmt")) ?? "");
  };
  return nodes.some((node) => {
    if (node.nodeName !== "w:p" || !hasWords(node)) return false;
    const own = childOf(node, "w:pPr");
    const style = styled.find((each) => each.getAttribute("w:styleId") === valueOf(childOf(own, "w:pStyle")));
    const given = childOf(own, "w:numPr") ?? childOf(childOf(style, "w:pPr"), "w:numPr");
    return given !== undefined && isNumbered(given);
  });
}

/** Whether words stand around the text: a note it points to, or a page's top or foot with any in it. */
async function hasAround(nodes: readonly Element[], parts: Parts): Promise<boolean> {
  if (nodes.some(({ nodeName }) => nodeName === "w:footnoteReference" || nodeName === "w:endnoteReference")) {
    return true;
  }
  const around = [...parts].filter(([name]) => AROUND.test(name));
  return (await Promise.all(around.map(async ([, read]) => hasWords(await read())))).includes(true);
}

/** A picture, today's or an older one, a chart or a diagram, by its name in whichever part draws it. */
const PICTURES: ReadonlySet<string> = new Set(["blip", "imagedata", "chart", "relIds"]);

async function leftOutOf(body: Element, parts: Parts): Promise<readonly WordPart[]> {
  const nodes = nodesIn(body);
  const has: Readonly<Record<WordPart, boolean>> = {
    around: await hasAround(nodes, parts),
    pictures: nodes.some(({ localName }) => PICTURES.has(localName)),
    formulas: nodes.some(({ nodeName }) => nodeName === "m:oMath"),
    numbers: await hasNumbers(nodes, parts),
  };
  return (["around", "pictures", "formulas", "numbers"] as const).filter((part) => has[part]);
}

/** The text of a .docx, a line for each paragraph. One a password locks is no zip, and is told apart before this. */
export async function readWord(bytes: Uint8Array<ArrayBuffer>): Promise<ReadText> {
  try {
    const parts = partsOf(bytes);
    const words = [...parts].find(([name]) => WORDS.test(name))?.[1];
    // A zip of something else, such as a spreadsheet.
    if (words === undefined) throw new Unreadable("other");
    const document = await words();
    const body = Array.from(document.children).find((child) => child.nodeName === "w:body");
    if (body === undefined) throw new Unreadable("damaged");
    const left = await leftOutOf(body, parts);
    return { text: wordsIn(body), leftOut: left.length === 0 ? [] : [{ what: "parts", parts: left }] };
  } catch (error) {
    if (error instanceof Unreadable) throw error;
    // Cut short, or never a Word file: a read past its end, or a part that does not inflate.
    throw new Unreadable("damaged");
  }
}
