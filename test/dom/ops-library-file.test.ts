// A file chosen for the call library, told by its bytes and read (apps/ops/src/library/read-file.ts).

import { Document, Packer, Paragraph } from "docx";
import { describe, expect, it } from "vitest";
import { readFile } from "../../apps/ops/src/library/read-file.ts";

const bytesOf = (text: string) => new Uint8Array(new TextEncoder().encode(text));

describe("a file chosen for the library", () => {
  it("is read as text, its Hindi kept and its byte order mark left out", async () => {
    expect(await readFile(bytesOf("\ufeffSay नमस्ते first."))).toBe("Say नमस्ते first.");
  });

  it("is read as a Word file by what it holds", async () => {
    const file = new Document({ sections: [{ children: [new Paragraph("Speak slowly.")] }] });
    expect((await readFile(new Uint8Array(await Packer.toArrayBuffer(file)))).trim()).toBe("Speak slowly.");
  });

  it.each([
    ["locked", [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]],
    ["damaged", [0x50, 0x4b, 0x03, 0x04, 1, 2, 3]],
    ["other", [0x89, 0x50, 0x4e, 0x47, 0, 1]],
    ["other", []],
  ])("is refused as %s", async (why, bytes) => {
    await expect(readFile(new Uint8Array(bytes))).rejects.toMatchObject({ why });
  });
});
