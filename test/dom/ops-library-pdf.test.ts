// A PDF chosen for the call library (apps/ops/src/library/read-pdf.ts), read by the reader itself. The browser gives it
// a worker, which e2e/ops/library.e2e.ts proves; here the same code runs beside the test.

import { beforeAll, describe, expect, it } from "vitest";
import { readFile } from "../../apps/ops/src/library/read-file.ts";

beforeAll(async () => {
  const reader: unknown = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs");
  Object.assign(globalThis, { pdfjsWorker: reader });
});

/** A PDF of its objects, numbered from 1, the first its catalogue; `trailer` adds to what the file says of itself. */
function pdfOf(objects: readonly string[], trailer = ""): Uint8Array<ArrayBuffer> {
  let file = "%PDF-1.4\n";
  const starts = objects.map((object, index) => {
    const start = file.length;
    file += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
    return start;
  });
  const table = starts.map((start) => `${String(start).padStart(10, "0")} 00000 n \n`).join("");
  const size = String(objects.length + 1);
  const at = String(file.length);
  file += `xref\n0 ${size}\n0000000000 65535 f \n${table}trailer\n<< /Size ${size} /Root 1 0 R ${trailer} >>\n`;
  return new Uint8Array(new TextEncoder().encode(`${file}startxref\n${at}\n%%EOF\n`));
}

/** A PDF with a page for each list of lines. */
function pages(...all: readonly (readonly string[])[]): readonly string[] {
  const kids = all.map((_, index) => `${String(4 + index * 2)} 0 R`).join(" ");
  return [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${String(all.length)} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...all.flatMap((lines, index) => {
      const words = `BT /F1 12 Tf 72 720 Td ${lines.map((line) => `(${line}) Tj 0 -16 Td`).join(" ")} ET`;
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${String(5 + index * 2)} 0 R >>`,
        `<< /Length ${String(words.length)} >>\nstream\n${words}\nendstream`,
      ];
    }),
  ];
}

describe("a PDF chosen for the library", () => {
  it("is read line by line, an empty line between its pages, and its bytes are left to send", async () => {
    const bytes = pdfOf(pages(["Speak slowly.", "Say the name once."], ["Never promise a time."]));
    const before = bytes.slice();
    expect(await readFile(bytes)).toBe("Speak slowly.\nSay the name once.\n\nNever promise a time.");
    expect(bytes).toEqual(before);
  });

  it("gives no text where it is a scan", async () => {
    expect(await readFile(pdfOf(pages([])))).toBe("");
  });

  it("is refused as locked where it opens with a password", async () => {
    const hash = "00".repeat(32);
    const locked = `/Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O <${hash}> /U <${hash}> >> /ID [<00> <00>]`;
    await expect(readFile(pdfOf(pages(["Hidden."]), locked))).rejects.toMatchObject({ why: "locked" });
  });

  it("is refused as damaged where nothing of it is left but its first line", async () => {
    await expect(readFile(new Uint8Array(new TextEncoder().encode("%PDF-1.7\n1 0 ob")))).rejects.toMatchObject({
      why: "damaged",
    });
  });
});
