// A file chosen for the call library, told by its bytes and read (apps/ops/src/library/read-file.ts).

import { Document, Packer, Paragraph } from "docx";
import { describe, expect, it } from "vitest";
import { readFile } from "../../apps/ops/src/library/read-file.ts";

const bytesOf = (text: string) => new Uint8Array(new TextEncoder().encode(text));
const textOf = async (bytes: Uint8Array<ArrayBuffer>) => (await readFile(bytes)).text;
/** A file of the older Office kind, with one part of this name in it. */
const olderOffice = (part: string) => {
  const file = new Uint8Array(4096);
  file.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  file.set(Buffer.from(part, "utf16le"), 1024);
  return file;
};

describe("a file chosen for the library", () => {
  it("is read as text, its Hindi kept and its byte order mark left out", async () => {
    expect(await textOf(bytesOf("\ufeffSay नमस्ते first."))).toBe("Say नमस्ते first.");
  });

  it("is read as a Word file by what it holds", async () => {
    const file = new Document({ sections: [{ children: [new Paragraph("Speak slowly.")] }] });
    expect((await textOf(new Uint8Array(await Packer.toArrayBuffer(file)))).trim()).toBe("Speak slowly.");
  });

  it("is read as text however an older Windows program saved it", async () => {
    const line = "Don’t rush.";
    expect(await textOf(new Uint8Array([0xff, 0xfe, ...Buffer.from(line, "utf16le")]))).toBe(line);
    expect(await textOf(new Uint8Array([0xfe, 0xff, ...Buffer.from(line, "utf16le").swap16()]))).toBe(line);
    expect(await textOf(new Uint8Array([...bytesOf("Don"), 0x92, ...bytesOf("t rush.")]))).toBe(line);
  });

  it.each([
    ["locked", olderOffice("EncryptedPackage")],
    ["old", olderOffice("WordDocument")],
    ["old", bytesOf(String.raw`{\rtf1\ansi Keep it dry.\par}`)],
    ["damaged", [0x50, 0x4b, 0x03, 0x04, 1, 2, 3]],
    ["other", [0x89, 0x50, 0x4e, 0x47, 0, 1]],
    ["other", []],
  ])("is refused as %s", async (why, bytes) => {
    await expect(readFile(new Uint8Array(bytes))).rejects.toMatchObject({ why });
  });
});
