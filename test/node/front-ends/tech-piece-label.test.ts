// The piece step checks a label on the phone with the API's own rule (src/config/pieces.ts), so a
// label the API would refuse is caught where it can still be put right
// (apps/tech/src/steps/label.ts), and the upload queue counts a set by what the
// API confirmed (apps/tech/src/lib/sets.ts).

import { describe, expect, it } from "vitest";
import { asLabel, isLabel } from "../../../apps/tech/src/steps/label.ts";
import type { Frame, Queued } from "../../../apps/tech/src/store/outbox.ts";
import type { SetFrame } from "../../../apps/tech/src/store/records.ts";
import { anglesRefused, anglesTaken, photoSets, sentOf } from "../../../apps/tech/src/lib/sets.ts";

describe("a piece’s label", () => {
  it("reads a space as the hyphen it stands for, and small letters as capitals", () => {
    expect(asLabel("mm-std-7193 c")).toBe("MM-STD-7193-C");
    expect(asLabel(" MM STD  4417 - B")).toBe("MM-STD-4417-B");
    expect(isLabel(asLabel("mm-std-7193 c"))).toBe(true);
  });

  it("keeps a label that is not one from Next", () => {
    expect(isLabel("MM-STD-71")).toBe(false);
    expect(isLabel("MM-STD-7193 C")).toBe(false);
  });
});

const frame = (job: string, phase: "before" | "after", angle: SetFrame["angle"], at: number): Frame => ({
  id: `${job}:${phase}:${angle}`,
  job_id: job,
  phase,
  angle,
  frame: new Blob(),
  kept_at: at,
});

const setWrite = (job: string, kind: "before_photos" | "after_photos"): Queued => ({
  seq: 1,
  id: "e",
  job_id: job,
  kind,
  path: "",
  body: null,
  queued_at: 0,
  state: "waiting",
  note: null,
  fields: [],
  starts_at: null,
  moved: null,
  request_id: null,
  attempts: 0,
  next_at: null,
});

describe("a photograph set on its way", () => {
  it("counts nothing sent while its photographs are only held on the phone", () => {
    const held = ["front", "top", "left", "right", "hair"] as const;
    const [set] = photoSets(
      held.map((angle, at) => frame("a", "before", angle, at)),
      [setWrite("a", "before_photos")],
    );
    expect(set).toMatchObject({ job: "a", phase: "before", held: 5, queued: true });
    expect(set === undefined ? -1 : sentOf(set)).toBe(0);
  });

  it("counts each photograph the API confirmed, which the phone let go of", () => {
    const [set] = photoSets([frame("a", "before", "hair", 0)], [setWrite("a", "before_photos")]);
    expect(set === undefined ? -1 : sentOf(set)).toBe(4);
  });

  it("counts a set still being taken as a set, with nothing sent, and each phase as its own", () => {
    const sets = photoSets([frame("a", "after", "front", 1), frame("a", "before", "front", 0)], []);
    expect(sets.map((set) => [set.phase, set.queued])).toEqual([
      ["before", false],
      ["after", false],
    ]);
  });

  // docs/decisions/0406-service-your-own-patch.md: it goes with the close, and no after set was begun.
  it("counts no set for the photograph a visit closes as one that can't be serviced with", () => {
    const body = { outcome: "partial", reason: "cannot_service", cannot_service: true };
    const close: Queued = { ...setWrite("a", "before_photos"), kind: "outcome", body };
    const held = [frame("a", "after", "hair", 1), frame("b", "after", "hair", 2)];
    expect(photoSets(held, [close]).map((set) => set.job)).toEqual(["b"]);
    expect(photoSets(held, []).map((set) => set.job)).toEqual(["a", "b"]);
  });

  // A set read "0 of 5 sent" while photographs were already on the server.
  it("counts a photograph whose thumbnail is still to go as sent: the photograph has reached us", () => {
    const up: Frame = { ...frame("a", "before", "top", 0), take: "t" };
    const [set] = photoSets([up, frame("a", "before", "left", 1)], [setWrite("a", "before_photos")]);
    expect(set).toMatchObject({ held: 2, up: 1 });
    expect(set === undefined ? -1 : sentOf(set)).toBe(4);
  });
});

// A refused set is taken again with only its refused angles, and what reached us counted.
describe("the angles of a set already taken", () => {
  it("are the frames on the phone, in the order taken, while the set is being taken", () => {
    const taken = anglesTaken([frame("a", "before", "left", 2), frame("a", "before", "front", 1)], [], "a", "before");
    expect(taken).toEqual([
      { angle: "front", frameId: "a:before:front", sending: false },
      { angle: "left", frameId: "a:before:left", sending: false },
    ]);
  });

  it("are not taken again while the finished set waits to go, since a frame may be going up", () => {
    const held = [frame("a", "before", "hair", 1)];
    expect(anglesTaken(held, [setWrite("a", "before_photos")], "a", "before")).toContainEqual({
      angle: "hair",
      frameId: "a:before:hair",
      sending: true,
    });
  });

  it("count each angle no longer on the phone once the set is finished, and leave out a refused frame", () => {
    const refused: Frame = { ...frame("a", "before", "top", 0), refused: true };
    const held = [refused, frame("a", "before", "hair", 1)];
    const finished: Queued = { ...setWrite("a", "before_photos"), state: "refused", note: "photo_rejected" };

    expect(anglesTaken(held, [finished], "a", "before")).toEqual([
      { angle: "front", frameId: null, sending: false },
      { angle: "left", frameId: null, sending: false },
      { angle: "right", frameId: null, sending: false },
      { angle: "hair", frameId: "a:before:hair", sending: false },
    ]);
    expect(anglesRefused(held, "a", "before")).toEqual(["top"]);
  });

  it("take nothing from another job’s or another phase’s frames", () => {
    const others = [frame("b", "before", "front", 0), frame("a", "after", "front", 1)];
    expect(anglesTaken(others, [setWrite("b", "before_photos")], "a", "before")).toEqual([]);
    expect(anglesRefused([{ ...frame("b", "before", "top", 0), refused: true }], "a", "before")).toEqual([]);
  });
});
