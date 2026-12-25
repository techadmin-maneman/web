// What the library and a kind of call say of a change: no file is said to be used by calls where no kind uses it, none
// is said to take a change at once, and a part said in the plural is spoken of as many.

import { describe, expect, it } from "vitest";
import { callKinds } from "../../../../apps/ops/src/content/call-kinds.ts";
import { library } from "../../../../apps/ops/src/content/library.ts";

const AT = "2026-12-20T06:00:00.000Z";
const TODAY = "2026-12-20";

describe("the library's words", () => {
  it("speak of calls only where a kind of call uses the file", () => {
    for (const words of [library.replace.done, library.history.body, library.history.opens, library.fileMissing]) {
      expect(words(true)).toMatch(/\bcalls\b/i);
      expect(words(false)).not.toMatch(/\bcalls\b/i);
    }
  });

  it("say calls take a change in a few minutes, as they wait for the agents to be brought up to date", () => {
    const { replace, history } = library;
    for (const words of [callKinds.approve.done, replace.done(true), history.body(true), history.opens(true)])
      expect(words).toMatch(/^(?!.*from now).*in a few minutes/);
  });
});

describe("a kind of call's words on what came first", () => {
  it.each([
    [["brief"], "its", "It is"],
    [["library"], "their", "They are"],
    [["told"], "their", "They are"],
    [["brief", "voice"], "their", "They are"],
  ] as const)("speak of %j as %s", (parts, whose, they) => {
    expect(callKinds.first.replace(parts)).toBe(`Save again to put yours in ${whose} place.`);
    expect(callKinds.first.whileReading("Rohit", parts, AT, TODAY)).toContain(`${they} marked below.`);
  });
});
