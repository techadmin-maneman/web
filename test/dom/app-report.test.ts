// A report and its photographs (apps/app/src/issues/file-report.ts, useReportPhotos.ts): filed once whatever became of
// its answer, for the one who pressed Send alone; and no photograph lost to another pick or to another file.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { booking, issues } from "../../apps/app/src/content.ts";
import { fileReport, type Report } from "../../apps/app/src/issues/file-report.ts";
import { underWay } from "../../apps/app/src/issues/sent-once.ts";
import { useReportPhotos } from "../../apps/app/src/issues/useReportPhotos.ts";
import { rememberSignedIn } from "../../apps/app/src/lib/signed-out.ts";
import { somebodyIn } from "./app-somebody-in.ts";

const calls = vi.hoisted(() => ({ reportProblem: vi.fn(), problemPhoto: vi.fn() }));
vi.mock("../../apps/app/src/api.ts", async (original) => {
  const real = await original<typeof import("../../apps/app/src/api.ts")>();
  return { ...real, api: { ...real.api, ...calls } };
});
vi.mock("../../apps/app/src/lib/usage.ts", () => ({ usage: vi.fn() }));
/** Each file's read, ended by the test. */
const reads = vi.hoisted(() => new Map<string, (photo: Blob | null) => void>());
vi.mock("../../apps/app/src/issues/small-photo.ts", () => ({
  readable: (file: File) => new Promise((resolve) => reads.set(file.name, resolve)),
}));

const LOST = { ok: false, status: 0, code: "offline", fields: [] };
const FILED = { ok: true, body: { reference: "MM-ISS-0042" } };
const report = (text: string): Report => ({ about: "itching", visit: null, text });
const keys = () => calls.reportProblem.mock.calls.map(([, key]) => key as string);

beforeEach(somebodyIn);
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  for (const call of Object.values(calls)) call.mockReset();
  calls.reportProblem.mockResolvedValue(FILED);
  calls.problemPhoto.mockResolvedValue({ ok: true });
});

it("sends each report under its own key until it is filed, another sent between or not", async () => {
  calls.reportProblem.mockResolvedValueOnce(LOST).mockResolvedValueOnce(LOST);
  expect(await fileReport(report("A"), [])).toMatchObject({ is: "not filed", words: booking.notChecked });
  await fileReport(report("B"), []);
  expect(await fileReport(report("A"), [])).toMatchObject({ is: "filed" });
  await fileReport(report("A"), []);
  const [first, second, again, after] = keys();
  expect(again).toBe(first);
  expect(new Set([first, second, after]).size).toBe(3);
});

it("never sends one person's report under another's key", async () => {
  calls.reportProblem.mockResolvedValueOnce(LOST);
  await fileReport(report("the same"), []);
  await somebodyIn();
  await fileReport(report("the same"), []);
  expect(new Set(keys()).size).toBe(2);
});

it("sends no photograph once somebody else is in, and counts those with no answer", async () => {
  calls.problemPhoto.mockResolvedValueOnce(LOST);
  const two = [new Blob(["a"]), new Blob(["b"])];
  expect(await fileReport(report("C"), two)).toMatchObject({ is: "filed", photosLost: 1 });
  calls.problemPhoto.mockClear();
  calls.reportProblem.mockImplementation(() => {
    rememberSignedIn();
    return Promise.resolve(FILED);
  });
  expect(await fileReport(report("D"), two)).toEqual({ is: "left" });
  expect(calls.problemPhoto).not.toHaveBeenCalled();
});

it("holds the report's turn until its photographs have been sent", async () => {
  const held: boolean[] = [];
  calls.problemPhoto.mockImplementation(() => {
    held.push(underWay("MM-ISS-0042") !== null);
    return Promise.resolve({ ok: true });
  });
  await fileReport(report("F"), [new Blob(["a"]), new Blob(["b"])]);
  expect([held, underWay("MM-ISS-0042")]).toEqual([[true, true], null]);
});

it.each([
  ["refused", 400, ["text"], issues.raise.failed, false],
  ["of a visit that is not theirs", 404, [], issues.raise.failed, true],
  ["still being filed", 409, [], booking.notChecked, false],
  ["over the day's limit", 429, [], issues.raise.limited, false],
])("says of one %s what is so", async (_, status, fields, words, isNoVisit) => {
  calls.reportProblem.mockResolvedValue({ ok: false, status, code: "x", fields });
  const sent = await fileReport({ ...report("E"), visit: "v" }, []);
  expect(sent).toEqual({ is: "not filed", words, isNoVisit });
});

let root: Root;
let photos: ReturnType<typeof useReportPhotos>;
function Tray() {
  photos = useReportPhotos();
  return null;
}
const file = (name: string) => new File([name], name);
const ends = async (name: string, photo: Blob | null) => {
  await act(async () => {
    reads.get(name)?.(photo);
    await Promise.resolve();
  });
};
const sizes = () => photos.picked.map(({ photo }) => photo?.size ?? null);
function draw() {
  root = createRoot(document.createElement("div"));
  act(() => {
    root.render(createElement(Tray));
  });
}
afterEach(() => {
  act(() => {
    (root as Root | undefined)?.unmount();
  });
});

it("keeps both of two picks, whichever is read first, in the order picked", async () => {
  draw();
  act(() => {
    photos.pick([file("one")]);
    photos.pick([file("two")]);
  });
  await ends("two", new Blob(["22"]));
  await ends("one", new Blob(["1"]));
  expect(sizes()).toEqual([1, 2]);
});

it("loses no photograph to one that cannot be read, or that is over the three, and says both", async () => {
  draw();
  act(() => {
    photos.pick(["a", "b", "c", "d"].map(file));
  });
  await ends("b", null);
  await ends("a", new Blob(["1"]));
  await ends("c", new Blob(["333"]));
  expect([sizes(), photos.isUnread, photos.isOver]).toEqual([[1, 3], true, true]);
});

it("does not bring back one taken out while it was read", async () => {
  draw();
  act(() => {
    photos.pick([file("gone")]);
  });
  act(() => {
    photos.remove(photos.picked[0]?.id ?? 0);
  });
  await ends("gone", new Blob(["1"]));
  expect([sizes(), await photos.allRead()]).toEqual([[], []]);
});
