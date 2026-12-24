// A PDF chosen for the call library (apps/ops/src/library/read-pdf.ts), read by the reader itself. The browser gives it
// a worker, which e2e/ops/library.e2e.ts proves; here the same code runs beside the test.

import { beforeAll, describe, expect, it } from "vitest";
import { readFile } from "../../apps/ops/src/library/read-file.ts";
import { LOCKED, pages, pdfOf } from "../fixtures/pdf-file.ts";

/** The reader's worker, which comes with no types: its name is put together, so none are looked for. */
const WORKER = ["pdfjs-dist/legacy/build", "pdf.worker.min.mjs"].join("/");

beforeAll(async () => {
  const reader: unknown = await import(WORKER);
  Object.assign(globalThis, { pdfjsWorker: reader });
});

describe("a PDF chosen for the library", () => {
  it("is read line by line, an empty line between its pages, and its bytes are left to send", async () => {
    const bytes = pdfOf(pages(["Speak slowly.", "Say the name once."], ["Never promise a time."]));
    const before = bytes.slice();
    expect(await readFile(bytes)).toEqual({
      text: "Speak slowly.\nSay the name once.\n\nNever promise a time.",
      leftOut: [],
    });
    expect(bytes).toEqual(before);
  });

  it("gives no text where it is a scan", async () => {
    expect((await readFile(pdfOf(pages([])))).text).toBe("");
  });

  it("names the pages with no text among those that have some, a scan or one that is damaged", async () => {
    const damaged = [...pages(["One."], [], ["Three."], ["Four."])];
    damaged[10] = "<< /Length 5 /Filter /FlateDecode >>\nstream\nxxxxx\nendstream";
    expect(await readFile(pdfOf(damaged))).toEqual({
      text: "One.\n\n\n\nThree.",
      leftOut: [{ what: "pages", pages: [2, 4] }],
    });
  });

  it("names a page cut short in the middle of its words, and gives those before the cut", async () => {
    const cut = [...pages(["One."], ["Keep it dry.", "Never wash it hot."], ["Three."])];
    const words = "BT /F1 12 Tf 72 720 Td (Keep it dry.) Tj 0 -16 Td (Never wa";
    cut[6] = `<< /Length ${String(words.length)} >>\nstream\n${words}\nendstream`;
    expect(await readFile(pdfOf(cut))).toEqual({
      text: "One.\n\nKeep it dry.\n\nThree.",
      leftOut: [{ what: "cut", pages: [2] }],
    });
  });

  it("is refused as locked where it opens with a password", async () => {
    await expect(readFile(pdfOf(pages(["Hidden."]), LOCKED))).rejects.toMatchObject({ why: "locked" });
  });

  it("is refused as damaged where nothing of it is left but its first line", async () => {
    await expect(readFile(new Uint8Array(new TextEncoder().encode("%PDF-1.7\n1 0 ob")))).rejects.toMatchObject({
      why: "damaged",
    });
  });
});
