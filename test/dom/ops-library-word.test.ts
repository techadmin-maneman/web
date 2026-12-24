// The text read from a Word file in the browser (apps/ops/src/library/read-word.ts), from real files made here.

import { DeletedTextRun, Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from "docx";
import { describe, expect, it } from "vitest";
import { readWord } from "../../apps/ops/src/library/read-word.ts";

type Children = ConstructorParameters<typeof Document>[0]["sections"][number]["children"];
const wordFile = async (children: Children): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await Packer.toArrayBuffer(new Document({ sections: [{ children }] })));

describe("a Word file", () => {
  it("is read a line for each paragraph, its tabs and its Hindi kept", async () => {
    const file = await wordFile([
      new Paragraph("Say one thing, then stop & listen."),
      new Paragraph({ children: [new TextRun("Name:\tNeha"), new TextRun({ text: " Kapoor", bold: true })] }),
      new Paragraph("नमस्ते"),
    ]);
    expect((await readWord(file)).trim()).toBe("Say one thing, then stop & listen.\nName:\tNeha Kapoor\nनमस्ते");
  });

  it("gives a table's cells in order, and leaves out what a tracked change took out", async () => {
    const cell = (text: string) => new TableCell({ children: [new Paragraph(text)] });
    const gone = new DeletedTextRun({ text: "never this", id: 1, author: "Neha", date: "2026-01-05T06:00:00Z" });
    const file = await wordFile([
      new Table({ rows: [new TableRow({ children: [cell("Wash"), cell("Twice a week")] })] }),
      new Paragraph({ children: [new TextRun("Kept. "), gone] }),
    ]);
    const text = await readWord(file);
    expect(text).toContain("Wash\nTwice a week\n");
    expect(text).toContain("Kept.");
    expect(text).not.toContain("never this");
  });

  it("is damaged where it is cut short, or is a zip of something else", async () => {
    const file = await wordFile([new Paragraph("Whole.")]);
    await expect(readWord(file.slice(0, file.length / 2))).rejects.toMatchObject({ why: "damaged" });
    const other = new Uint8Array([0x50, 0x4b, 0x05, 0x06, ...new Array<number>(18).fill(0)]);
    await expect(readWord(other)).rejects.toMatchObject({ why: "damaged" });
  });
});
