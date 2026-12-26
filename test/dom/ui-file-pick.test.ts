// The upload box (packages/ui/FilePick.tsx): what is chosen stands in it by its name and size, another takes its place,
// and Remove empties it; and the text of a file its caller hears (apps/ops/src/lib/useFileText.ts), never one replaced
// or removed before it was read.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FILE_UNREAD } from "../../apps/ops/src/content/common.ts";
import { spend } from "../../apps/ops/src/content/spend.ts";
import { spendApi } from "../../apps/ops/src/spend/spend-api.ts";
import { SpendImport } from "../../apps/ops/src/spend/SpendImport.tsx";
import { useFileText } from "../../apps/ops/src/lib/useFileText.ts";
import { Field } from "../../packages/ui/Field.tsx";
import { FilePick } from "../../packages/ui/FilePick.tsx";
import { files } from "../../packages/ui/words.ts";

let page: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  Reflect.set(Element.prototype, "scrollIntoView", () => undefined);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

const box = () => {
  const input = page.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no box");
  return input;
};
const removes = () => page.querySelectorAll<HTMLButtonElement>(`button[aria-label="${files.remove}"]`);
const remove = () => {
  const [button] = removes();
  if (button === undefined) throw new Error("no Remove");
  return button;
};
const report = (name = "spends-december.csv", size = 2048) => new File(["x".repeat(size)], name);

/** The box given what the browser's picker hands it: a file, or none where it was closed. */
function pick(file?: File) {
  Object.defineProperty(box(), "files", { configurable: true, value: file === undefined ? [] : [file] });
  act(() => {
    box().dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function drawn(more: Partial<Parameters<typeof FilePick>[0]> = {}, error?: string) {
  const heard: (string | null)[] = [];
  act(() => {
    root.render(
      createElement(Field, {
        label: "Report",
        error,
        children: (control) =>
          createElement(FilePick, {
            ...control,
            onFile: (file) => {
              heard.push(file?.name ?? null);
            },
            ...more,
          }),
      }),
    );
  });
  return heard;
}

/** What a screen reader hears after the box's name. */
const described = (element: Element) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ");

describe("an upload box", () => {
  it("says what to choose, in its caller's words where it has some", () => {
    drawn();
    expect(page.textContent).toContain(files.choose);
    drawn({ words: "Choose a CSV" });
    expect(page.textContent).toContain("Choose a CSV");
    expect(removes()).toHaveLength(0);
  });

  it("holds the file chosen by its name and size, heard with the box and with Remove", () => {
    const heard = drawn();
    pick(report());
    expect(heard).toEqual(["spends-december.csv"]);
    expect(page.textContent).not.toContain(files.choose);
    expect(described(box())).toBe("spends-december.csv 2 KB");
    expect(described(remove())).toBe("spends-december.csv 2 KB");
  });

  it("keeps the end of a name apart, so a long one is cut at its middle and no letter is split", () => {
    drawn();
    pick(report("दिसंबर की रिपोर्ट.csv"));
    const [start, end] = [...page.querySelectorAll('[class*="start"], [class*="end"]')].map((part) => part.textContent);
    expect(`${start}${end}`).toBe("दिसंबर की रिपोर्ट.csv");
    expect(end).toMatch(/^\p{L}.*\.csv$/u);
    expect(start).not.toBe("");
  });

  it("breaks a name no wider than its words, so no space is left at the cut", () => {
    drawn();
    pick(report("december, second copy.csv"));
    expect(page.querySelector('[class*="end"]')?.textContent).toBe("copy.csv");
    expect(described(box())).toContain("december, second copy.csv");
  });

  it("puts another in its place, and keeps the one it has where the picker is closed", () => {
    const heard = drawn();
    pick(report());
    pick(report("january.csv"));
    act(() => {
      box().click();
    });
    pick();
    expect(heard).toEqual(["spends-december.csv", "january.csv"]);
    expect(described(box())).toContain("january.csv");
  });

  it("empties with Remove, tells its caller, and keeps the keyboard in the box", () => {
    const heard = drawn();
    pick(report());
    act(() => {
      remove().click();
    });
    expect(heard).toEqual(["spends-december.csv", null]);
    expect(page.textContent).toContain(files.choose);
    expect(document.activeElement).toBe(box());
  });

  it("says it is busy as the file is read, and neither takes nor loses one while it is sent", () => {
    drawn();
    pick(report());
    drawn({ reading: true, disabled: true });
    expect(box().getAttribute("aria-busy")).toBe("true");
    expect(box().disabled).toBe(true);
    expect(remove().disabled).toBe(true);
  });

  it("is marked wrong, with why in its field's line and the file still in it", () => {
    drawn();
    pick(report());
    drawn({}, "This isn’t the report.");
    expect(box().getAttribute("aria-invalid")).toBe("true");
    expect(described(box())).toContain("This isn’t the report.");
    expect(described(box())).toContain("spends-december.csv");
  });

  it("shows a file held over it, and not words dragged across it", () => {
    drawn();
    const drag = (type: string, types: string[]) => {
      const event = new Event(type, { bubbles: true });
      Object.defineProperty(event, "dataTransfer", { value: { types } });
      act(() => {
        box().dispatchEvent(event);
      });
      return page.querySelector('[class*="over"]') !== null;
    };
    expect(drag("dragenter", ["text/plain"])).toBe(false);
    expect(drag("dragenter", ["Files"])).toBe(true);
    expect(drag("dragleave", ["Files"])).toBe(false);
    drag("dragenter", ["Files"]);
    expect(drag("drop", ["Files"])).toBe(false);
  });
});

describe("the text of a file", () => {
  /** A file whose reading ends when it is told to. */
  function slow(name: string) {
    let end: () => void = () => undefined;
    const file = report(name);
    file.text = () =>
      new Promise((done) => {
        end = () => {
          done(name);
        };
      });
    return {
      file,
      read: () =>
        act(async () => {
          end();
          await Promise.resolve();
        }),
    };
  }

  function Reader({ heard }: { heard: (string | null)[] }) {
    const file = useFileText((text) => {
      heard.push(text);
    });
    return createElement(FilePick, { onFile: file.onFile, reading: file.reading });
  }

  it("is heard once it is read, and not where the file was replaced or removed first", async () => {
    const heard: (string | null)[] = [];
    act(() => {
      root.render(createElement(Reader, { heard }));
    });
    const [first, second, third] = [slow("first"), slow("second"), slow("third")];
    pick(first.file);
    expect(box().getAttribute("aria-busy")).toBe("true");
    pick(second.file);
    await second.read();
    expect(box().getAttribute("aria-busy")).toBeNull();
    await first.read();
    expect(heard).toEqual([null, null, "second"]);
    pick(third.file);
    act(() => {
      remove().click();
    });
    await third.read();
    expect(heard).toEqual([null, null, "second", null, null]);
  });

  // The box names the new file at once, so the old one's rows are never what the button sends.
  it("leaves a form nothing to send from the moment another is given, and says one that cannot be read", async () => {
    act(() => {
      root.render(createElement(SpendImport, { onImported: () => undefined, onCancel: () => undefined }));
    });
    const sends = vi.spyOn(spendApi, "import").mockReturnValue(new Promise(() => undefined));
    const press = () => {
      act(() => {
        page.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
      });
    };
    const monday = report("monday.csv");
    monday.text = () => Promise.resolve("Day,Campaign,Cost\n2026-09-19,gurgaon-search,1250.00\n");
    pick(monday);
    await act(() => Promise.resolve());
    expect(page.textContent).toContain(spend.import.read(1, "Rs. 1,250"));
    let fail: () => void = () => undefined;
    const tuesday = report("tuesday.csv");
    tuesday.text = () =>
      new Promise((_, reject) => {
        fail = () => {
          reject(new DOMException("moved", "NotReadableError"));
        };
      });
    pick(tuesday);
    expect(page.textContent).toContain("tuesday.csv");
    press();
    await act(async () => {
      fail();
      await Promise.resolve();
    });
    press();
    expect(sends).not.toHaveBeenCalled();
    expect(page.querySelector('[role="alert"]')?.textContent).toBe(FILE_UNREAD);
    expect(page.textContent).not.toContain(spend.import.read(1, "Rs. 1,250"));
  });
});
