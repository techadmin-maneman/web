// The text read from a Word file in the browser (apps/ops/src/library/read-word.ts), from real files made here.

import {
  DeletedTextRun,
  Document,
  Footer,
  FootnoteReferenceRun,
  Header,
  ImageRun,
  LevelFormat,
  Math as Formula,
  MathRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
} from "docx";
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readWord } from "../../apps/ops/src/library/read-word.ts";

type Children = ConstructorParameters<typeof Document>[0]["sections"][number]["children"];
const wordFile = async (children: Children): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await Packer.toArrayBuffer(new Document({ sections: [{ children }] })));

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
/** A zip of one part, by its name: a Word file's words, written as Word writes what no library here can make. */
function zipOf(name: string, part: string): Uint8Array<ArrayBuffer> {
  const [title, packed] = [Buffer.from(name), deflateRawSync(Buffer.from(part))];
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(title.length, 26);
  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt16LE(8, 10);
  entry.writeUInt32LE(packed.length, 20);
  entry.writeUInt16LE(title.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(local.length + title.length + packed.length, 16);
  return new Uint8Array(Buffer.concat([local, title, packed, entry, title, end]));
}
const packed = async (options: ConstructorParameters<typeof Document>[0]) =>
  readWord(new Uint8Array(await Packer.toArrayBuffer(new Document(options))));
const written = (body: string, name = "word/document.xml") =>
  readWord(zipOf(name, `<w:document ${W}><w:body>${body}</w:body></w:document>`));

describe("a Word file", () => {
  it("is read a line for each paragraph, its tabs and its Hindi kept", async () => {
    const file = await wordFile([
      new Paragraph("Say one thing, then stop & listen."),
      new Paragraph({ children: [new TextRun("Name:\tNeha"), new TextRun({ text: " Kapoor", bold: true })] }),
      new Paragraph("नमस्ते"),
    ]);
    expect((await readWord(file)).text.trim()).toBe("Say one thing, then stop & listen.\nName:\tNeha Kapoor\nनमस्ते");
  });

  it("gives a table's cells in order, and leaves out what a tracked change took out", async () => {
    const cell = (text: string) => new TableCell({ children: [new Paragraph(text)] });
    const gone = new DeletedTextRun({ text: "never this", id: 1, author: "Neha", date: "2026-01-05T06:00:00Z" });
    const file = await wordFile([
      new Table({ rows: [new TableRow({ children: [cell("Wash"), cell("Twice a week")] })] }),
      new Paragraph({ children: [new TextRun("Kept. "), gone] }),
    ]);
    const { text } = await readWord(file);
    expect(text).toContain("Wash\nTwice a week\n");
    expect(text).toContain("Kept.");
    expect(text).not.toContain("never this");
  });

  it("keeps what Word writes as a mark of its own, and gives words that were moved once", async () => {
    const run = (inside: string) => `<w:p><w:r>${inside}</w:r></w:p>`;
    const read = async (inside: string) => (await written(run(inside))).text.trim();
    expect(await read("<w:t>Lasts 6</w:t><w:noBreakHyphen/><w:t>8 months</w:t>")).toBe("Lasts 6-8 months");
    expect(await read("<w:t>hair</w:t><w:softHyphen/><w:t>line</w:t>")).toBe("hairline");
    expect(await read("<w:t>Day</w:t><w:ptab/><w:t>Time</w:t>")).toBe("Day\tTime");
    expect(await read('<w:sym w:font="Symbol" w:char="F0B7"/><w:t> Wash</w:t>')).toBe("• Wash");
    expect(await read('<w:sym w:font="Wingdings" w:char="F0FC"/><w:t> Dry</w:t>')).toBe("✓ Dry");
    expect(await read('<w:t>a</w:t><w:sym w:font="Made up" w:char="F041"/><w:t>b</w:t>')).toBe("a\ufffdb");
    const moved = await written(
      "<w:p><w:moveFrom><w:r><w:t>Never on Sunday.</w:t></w:r></w:moveFrom></w:p><w:p><w:r><w:t>Kept.</w:t></w:r></w:p>" +
        "<w:p><w:moveTo><w:r><w:t>Never on Sunday.</w:t></w:r></w:moveTo></w:p>",
    );
    expect(moved.text.trim()).toBe("Kept.\nNever on Sunday.");
  });

  it("leaves out the marks a tracked change took out with its words", async () => {
    const run = (inside: string) => `<w:r>${inside}</w:r>`;
    const gone =
      run("<w:delText>8</w:delText><w:noBreakHyphen/><w:tab/><w:br/>") +
      run('<w:sym w:font="Symbol" w:char="F0B7"/><w:drawing><a:blip xmlns:a="urn:a"/></w:drawing>');
    const file = `<w:p>${run("<w:t>Lasts 6</w:t>")}<w:del>${gone}</w:del>${run('<w:t xml:space="preserve"> months</w:t>')}</w:p>`;
    expect(await written(file)).toEqual({ text: "Lasts 6 months\n", leftOut: [] });
  });

  it("is read where its main part has a number, as some programs name it", async () => {
    const { text } = await written("<w:p><w:r><w:t>Hello.</w:t></w:r></w:p>", "word/document2.xml");
    expect(text.trim()).toBe("Hello.");
  });

  it("says its headers, footers and footnotes are left out, only where it has words in them", async () => {
    const body = [new Paragraph("Body.")];
    const page = (words: string) => ({ children: [new Paragraph(words)] });
    const read = async (options: Parameters<typeof packed>[0]) => (await packed(options)).leftOut;
    const around = [{ what: "parts", parts: ["around"] }];
    expect(await read({ sections: [{ children: body }] })).toEqual([]);
    expect(await read({ sections: [{ headers: { default: new Header(page("")) }, children: body }] })).toEqual([]);
    expect(await read({ sections: [{ footers: { default: new Footer(page("Page")) }, children: body }] })).toEqual(
      around,
    );
    const noted = new Paragraph({ children: [new TextRun("Body."), new FootnoteReferenceRun(1)] });
    expect(await read({ footnotes: { 1: page("Ask first.") }, sections: [{ children: [noted] }] })).toEqual(around);
  });

  it("says its pictures, formulas and list numbers are left out, and nothing of a list of points", async () => {
    const level = { level: 0, format: LevelFormat.DECIMAL, text: "%1." };
    const read = async (...children: Paragraph[]) =>
      (await packed({ numbering: { config: [{ reference: "steps", levels: [level] }] }, sections: [{ children }] }))
        .leftOut;
    const step = new Paragraph({ text: "Wash it.", numbering: { reference: "steps", level: 0 } });
    const picture = new ImageRun({ type: "png", data: Buffer.from("a"), transformation: { width: 9, height: 9 } });
    const formula = new Formula({ children: [new MathRun("2:1")] });
    expect(await read(new Paragraph({ text: "Wash it.", bullet: { level: 0 } }))).toEqual([]);
    expect(await read(step)).toEqual([{ what: "parts", parts: ["numbers"] }]);
    expect(await read(new Paragraph({ children: [picture] }), new Paragraph({ children: [formula] }), step)).toEqual([
      { what: "parts", parts: ["pictures", "formulas", "numbers"] },
    ]);
  });

  it("says a list is numbered where its style is what numbers it", async () => {
    const style = { id: "Step", name: "Step", paragraph: { numbering: { reference: "steps", level: 0 } } };
    const level = { level: 0, format: LevelFormat.DECIMAL, text: "%1." };
    const { leftOut } = await packed({
      styles: { paragraphStyles: [style] },
      numbering: { config: [{ reference: "steps", levels: [level] }] },
      sections: [{ children: [new Paragraph({ text: "Wash it.", style: "Step" })] }],
    });
    expect(leftOut).toEqual([{ what: "parts", parts: ["numbers"] }]);
  });

  it("is damaged where it is cut short, and none of ours where it is a zip of something else", async () => {
    const file = await wordFile([new Paragraph("Whole.")]);
    await expect(readWord(file.slice(0, file.length / 2))).rejects.toMatchObject({ why: "damaged" });
    await expect(readWord(zipOf("xl/workbook.xml", "<a/>"))).rejects.toMatchObject({ why: "other" });
  });
});
