// A PDF written by hand, for the tests of what the console reads from one (apps/ops/src/library/read-pdf.ts).

const HASH = "00".repeat(32);
/** What a PDF that opens only with a password says of itself. */
export const LOCKED = `/Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O <${HASH}> /U <${HASH}> >> /ID [<00> <00>]`;

/** A PDF of its objects, numbered from 1, the first its catalogue; `trailer` adds to what the file says of itself. */
export function pdfOf(objects: readonly string[], trailer = ""): Uint8Array<ArrayBuffer> {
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
export function pages(...all: readonly (readonly string[])[]): readonly string[] {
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
