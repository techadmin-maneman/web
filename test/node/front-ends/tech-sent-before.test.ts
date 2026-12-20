// A refused step opens again with what it sent, not blank, so nothing is typed twice at the door
// (apps/tech/src/steps/sent-before.ts).

import { describe, expect, it } from "vitest";
import { checklistSent, outcomeSent, pieceSent } from "../../../apps/tech/src/steps/sent-before.ts";
import type { Queued } from "../../../apps/tech/src/store/outbox.ts";

const refused = (kind: Queued["kind"], body: unknown): Queued => ({
  seq: 1,
  id: "e",
  job_id: "a",
  kind,
  path: "",
  body: body as Queued["body"],
  queued_at: 0,
  state: "refused",
  note: "invalid_request",
  fields: [],
  starts_at: null,
  moved: null,
  request_id: null,
  attempts: 0,
  next_at: null,
});

describe("a refused checklist", () => {
  it("starts with the items it ticked that the card still lists", () => {
    const sent = refused("checklist", { done: ["scalp", "gone", "fit", 7] });
    expect(checklistSent(sent, ["scalp", "fit", "clean"])).toEqual(["scalp", "fit"]);
  });

  it("starts unticked with nothing refused, or a body of another shape", () => {
    expect(checklistSent(null, ["scalp"])).toEqual([]);
    expect(checklistSent(refused("checklist", { done: "scalp" }), ["scalp"])).toEqual([]);
  });
});

describe("a refused piece", () => {
  it("starts with the label, base, lot and why the piece that came off failed; that piece is the card's", () => {
    const sent = refused("piece", {
      piece_code: "MM-STD-7193 C",
      base: "Lace",
      supplier_lot: "LOT-5120",
      old_piece: { piece_code: "MM-STD-4417-B", failure_reason: "edges_lifting" },
    });
    expect(pieceSent(sent)).toEqual({
      declined: false,
      product: null,
      later: false,
      code: "MM-STD-7193 C",
      noLabel: false,
      base: "Lace",
      lot: "LOT-5120",
      stock: null,
      failure: "edges_lifting",
    });
  });

  it("keeps a one visit’s product, its fit booked for later, or that the client decided against the fit", () => {
    expect(pieceSent(refused("piece", { piece_code: "MM-STD-7193-C", product: "premium" }))).toMatchObject({
      declined: false,
      product: "premium",
      later: false,
    });
    expect(pieceSent(refused("piece", { product: "premium", fit_later: true }))).toMatchObject({
      product: "premium",
      later: true,
      code: "",
    });
    expect(pieceSent(refused("piece", { declined: true }))).toMatchObject({ declined: true, code: "" });
  });

  // A piece with no label sent none: the step opens again on its hair system, saying so (ADR 0291).
  it("keeps that the piece had no label, and the hair system picked for it", () => {
    expect(pieceSent(refused("piece", { no_label: true, stock_code: "HS-ESS-1B" }))).toMatchObject({
      noLabel: true,
      code: "",
      stock: "HS-ESS-1B",
    });
  });

  it("is nothing to start from with no refused step", () => {
    expect(pieceSent(null)).toBeNull();
  });
});

describe("a refused outcome", () => {
  it("starts as Done, or as Partial with its reason while the card still offers it", () => {
    const unwritten = { note: "", alert: "", patch: null };
    expect(outcomeSent(refused("outcome", { outcome: "done" }), [])).toEqual({
      choice: "done",
      reason: null,
      ...unwritten,
    });
    const partial = refused("outcome", { outcome: "partial", reason: "client_stopped_it" });
    expect(outcomeSent(partial, ["client_stopped_it"])).toEqual({
      choice: "partial",
      reason: "client_stopped_it",
      ...unwritten,
    });
    expect(outcomeSent(partial, ["piece_not_ready"])).toEqual({ choice: "partial", reason: null, ...unwritten });
  });

  it("keeps the note for the next technician and the alert as written, and drops one that is not text", () => {
    const written = refused("outcome", {
      outcome: "done",
      handoff_note: "Edge lifting at the left temple.",
      client_alert: "Allergic to latex.",
    });
    expect(outcomeSent(written, [])).toMatchObject({
      note: "Edge lifting at the left temple.",
      alert: "Allergic to latex.",
    });
    const odd = refused("outcome", {
      outcome: "partial",
      reason: "client_stopped_it",
      handoff_note: 7,
      client_alert: null,
    });
    expect(outcomeSent(odd, ["client_stopped_it"])).toMatchObject({ note: "", alert: "" });
  });

  it("keeps the patch they wear as it was picked, and drops one this build does not know", () => {
    const worn = { kind: "mono", brand: "Norvane", fitted_month: "2026-04", last_service_date: "2026-08-20" };
    const sent = (patch: unknown) =>
      outcomeSent(refused("outcome", { outcome: "done", current_patch: patch }), [])?.patch;
    expect(sent(worn)).toEqual(worn);
    const nothing = { brand: null, fitted_month: null, last_service_date: null };
    expect(sent({ kind: "none", fitted_month: null })).toEqual({ kind: "none", ...nothing });
    expect(sent({ kind: "wig", fitted_month: "2026-04" })).toBeNull();
    expect(sent("mono")).toBeNull();
  });

  it("starts with nothing chosen for a body it cannot read", () => {
    expect(outcomeSent(null, [])).toBeNull();
    expect(outcomeSent(refused("outcome", { outcome: "no_show" }), [])).toBeNull();
  });
});
