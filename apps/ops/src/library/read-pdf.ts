// The text of a PDF, read in the browser by Mozilla's reader (docs/decisions/0454-the-call-library.md). It reads in a
// worker of its own, so the page goes on answering, and only the words are asked of it: nothing is drawn. The build is the
// one for older browsers, as a phone's may be: the other calls what only this year's have.

import {
  getDocument,
  GlobalWorkerOptions,
  InvalidPDFException,
  OPS,
  PasswordException,
  VerbosityLevel,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import worker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { Unreadable, type LeftOut, type ReadText } from "./unreadable.ts";

GlobalWorkerOptions.workerSrc = worker;

type Page = Awaited<ReturnType<Awaited<ReturnType<typeof getDocument>["promise"]>["getPage"]>>;

/** What a file that did not open is refused as; anything else, such as a reader that did not load, is not the file's. */
function whyNotOpened(error: unknown): unknown {
  if (error instanceof PasswordException) return new Unreadable("locked");
  const damaged =
    error instanceof InvalidPDFException || (error instanceof Error && error.name === "UnknownErrorException");
  return damaged ? new Unreadable("damaged") : error;
}

async function wordsOf(page: Page): Promise<string> {
  const { items } = await page.getTextContent();
  return items.map((item) => ("str" in item ? `${item.str}${item.hasEOL ? "\n" : ""}` : "")).join("");
}

/** Whether a page ends in the middle of its words: the reader gives those before the cut and says nothing of it. */
async function isCut(page: Page): Promise<boolean> {
  const { fnArray } = await page.getOperatorList();
  return fnArray.lastIndexOf(OPS.beginText) > fnArray.lastIndexOf(OPS.endText);
}

/**
 * The text of a PDF, an empty line between two pages. A page with none, a scan or one that is damaged, is named beside
 * it, and so is one cut short; a file of nothing else gives an empty text.
 */
export async function readPdf(bytes: Uint8Array<ArrayBuffer>): Promise<ReadText> {
  // The reader takes the bytes it is given for good, and the file is still to be sent.
  const opening = getDocument({ data: bytes.slice(), verbosity: VerbosityLevel.ERRORS, disableFontFace: true });
  try {
    const pdf = await opening.promise.catch((error: unknown) => {
      throw whyNotOpened(error);
    });
    const pages: string[] = [];
    const without: number[] = [];
    const cut: number[] = [];
    try {
      for (let at = 1; at <= pdf.numPages; at += 1) {
        const page = await pdf.getPage(at);
        const words = await wordsOf(page);
        pages.push(words);
        if (!/[\p{L}\p{N}]/u.test(words)) without.push(at);
        else if (await isCut(page)) cut.push(at);
        page.cleanup();
      }
    } catch {
      throw new Unreadable("damaged");
    }
    const leftOut: LeftOut[] = [];
    if (without.length > 0) leftOut.push({ what: "pages", pages: without });
    if (cut.length > 0) leftOut.push({ what: "cut", pages: cut });
    return { text: pages.join("\n\n").trim(), leftOut };
  } finally {
    await opening.destroy();
  }
}
