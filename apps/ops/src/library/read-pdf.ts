// The text of a PDF, read in the browser by Mozilla's reader (docs/decisions/0454-the-call-library.md). It reads in a
// worker of its own, so the page goes on answering, and only the words are asked of it: nothing is drawn. The build is the
// one for older browsers, as a phone's may be: the other calls what only this year's have.

import {
  getDocument,
  GlobalWorkerOptions,
  InvalidPDFException,
  PasswordException,
  VerbosityLevel,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import worker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { Unreadable, type ReadText } from "./unreadable.ts";

GlobalWorkerOptions.workerSrc = worker;

type Pdf = Awaited<ReturnType<typeof getDocument>["promise"]>;

/** What a file that did not open is refused as; anything else, such as a reader that did not load, is not the file's. */
function whyNotOpened(error: unknown): unknown {
  if (error instanceof PasswordException) return new Unreadable("locked");
  const damaged =
    error instanceof InvalidPDFException || (error instanceof Error && error.name === "UnknownErrorException");
  return damaged ? new Unreadable("damaged") : error;
}

async function wordsOf(pdf: Pdf, page: number): Promise<string> {
  const { items } = await (await pdf.getPage(page)).getTextContent();
  return items.map((item) => ("str" in item ? `${item.str}${item.hasEOL ? "\n" : ""}` : "")).join("");
}

/**
 * The text of a PDF, an empty line between two pages. A page with none, a scan or one that is damaged, is named beside
 * it; a file of nothing else gives an empty text.
 */
export async function readPdf(bytes: Uint8Array<ArrayBuffer>): Promise<ReadText> {
  // The reader takes the bytes it is given for good, and the file is still to be sent.
  const opening = getDocument({ data: bytes.slice(), verbosity: VerbosityLevel.ERRORS });
  try {
    const pdf = await opening.promise.catch((error: unknown) => {
      throw whyNotOpened(error);
    });
    const pages: string[] = [];
    try {
      for (let page = 1; page <= pdf.numPages; page += 1) pages.push(await wordsOf(pdf, page));
    } catch {
      throw new Unreadable("damaged");
    }
    const without = pages.flatMap((words, at) => (/[\p{L}\p{N}]/u.test(words) ? [] : [at + 1]));
    return {
      text: pages.join("\n\n").trim(),
      leftOut: without.length === 0 ? [] : [{ what: "pages", pages: without }],
    };
  } finally {
    await opening.destroy();
  }
}
