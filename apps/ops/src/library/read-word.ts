// The text of a Word file, read in the browser (docs/decisions/0454-the-call-library.md): a .docx is a zip, whose one
// part with the words the platform can inflate and parse by itself, so no library is loaded for it.

import { Unreadable } from "./unreadable.ts";

const ENTRY = 0x02014b50;
const END = 0x06054b50;
/** The end record without its comment, and the longest comment it may carry. */
const END_SIZE = 22;
const LONGEST_COMMENT = 0xffff;
/** Far past any document's words: a small file made to grow without end is damaged. */
const INFLATED_AT_MOST = 40 * 1024 * 1024;
const WORDS = "word/document.xml";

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

/** The words' part of the zip, found through its directory, which stands at the file's end. */
async function wordsPart(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - END_SIZE;
  const first = Math.max(0, end - LONGEST_COMMENT);
  while (end >= first && view.getUint32(end, true) !== END) end -= 1;
  if (end < first) throw new Unreadable("damaged");
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left -= 1) {
    if (view.getUint32(at, true) !== ENTRY) throw new Unreadable("damaged");
    const [nameSize, extraSize, noteSize] = [28, 30, 32].map((from) => view.getUint16(at + from, true)) as [
      number,
      number,
      number,
    ];
    if (new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameSize)) === WORDS) {
      const local = view.getUint32(at + 42, true);
      const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const part = bytes.slice(from, from + view.getUint32(at + 20, true));
      return view.getUint16(at + 10, true) === 0 ? new TextDecoder().decode(part) : await inflated(part);
    }
    at += 46 + nameSize + extraSize + noteSize;
  }
  throw new Unreadable("damaged");
}

/** The words under a node, in order. What a change took out is not a `w:t`, and a drawing's older copy is passed over. */
function wordsIn(node: Element): string {
  switch (node.nodeName) {
    case "w:t":
      return node.textContent;
    case "w:tab":
      return "\t";
    case "w:br":
    case "w:cr":
      return "\n";
    case "mc:Fallback":
    case "w:pPr":
      return "";
    default: {
      const words = Array.from(node.children, wordsIn).join("");
      return node.nodeName === "w:p" ? `${words}\n` : words;
    }
  }
}

/** The text of a .docx, a line for each paragraph. One a password locks is no zip, and is told apart before this. */
export async function readWord(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  try {
    const xml = new DOMParser().parseFromString(await wordsPart(bytes), "application/xml");
    const body = Array.from(xml.documentElement.children).find((child) => child.nodeName === "w:body");
    if (body === undefined) throw new Unreadable("damaged");
    return wordsIn(body);
  } catch (error) {
    if (error instanceof Unreadable) throw error;
    // Cut short, or never a Word file: a read past its end, or a part that does not inflate.
    throw new Unreadable("damaged");
  }
}
