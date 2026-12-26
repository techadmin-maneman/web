// What a flow's steps say of the kinds of its calls (apps/ops/src/flows/FlowParts.tsx): the kind on a call, and one badge
// for what is to see to. All made up.

import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { flowPage as copy } from "../../apps/ops/src/content/flows.ts";
import { KindLine, StepBadge } from "../../apps/ops/src/flows/FlowParts.tsx";
import type { FlowPage } from "../../apps/ops/src/flows/flow-view.ts";
import { CALL_KINDS } from "../node/apps/ops/flow-reads.ts";

type Step = Parameters<typeof StepBadge>[0]["step"];
const call = (more: object) => ({ id: "ring", kind: "call", ...more }) as unknown as Step;
const branch = { id: "asked", kind: "branch", paths: [], otherwise: "end" } as Step;
const pageOf = (toApprove: string[] = [], lost: { step: string; choice: string | null }[] = []) =>
  ({
    flow: { call_kinds: CALL_KINDS, calls_to_approve: toApprove, lost },
  }) as unknown as FlowPage;
const said = (element: ReactElement) => {
  const holder = document.createElement("div");
  holder.innerHTML = renderToStaticMarkup(element);
  return holder.textContent;
};
const badge = (step: Step, page = pageOf()) => said(createElement(StepBadge, { page, step }));

describe("the badge of a step", () => {
  it.each([
    ["no kind", { call_kind: undefined }, [], copy.noKind],
    ["a kind that is not there", { call_kind: "retired" }, [], copy.noKind],
    ["no kind and words to approve", {}, ["ring"], copy.noKind],
    ["a kind whose agent gets ready", { call_kind: "service" }, [], copy.gettingReady],
    ["words to approve, and an agent not ready", { call_kind: "service" }, ["ring"], copy.toApprove],
    ["nothing to see to", { call_kind: "demo" }, [], ""],
    ["no kind, switched off", { off: true }, [], copy.off],
  ])("of a call with %s", (_, more, toApprove, words) => {
    expect(badge(call(more), pageOf(toApprove))).toBe(words);
  });

  const [answer, choice] = [
    { step: "asked", choice: null },
    { step: "asked", choice: "Family" },
  ];
  it.each([
    ["an answer", [answer], "Answer gone"],
    ["a choice alone", [choice], "Choice gone"],
    ["both", [choice, answer], "Answer gone"],
    ["what another branch asks", [{ step: "other", choice: null }], ""],
  ])("of a branch whose call does not find out %s", (_, lost, words) => {
    expect(badge(branch, pageOf([], lost))).toBe(words);
  });
});

it("names a call's kind over its words, and nothing where it has none", () => {
  const line = (more: object) =>
    said(createElement(KindLine, { page: pageOf(), step: call(more) as never, className: undefined }));
  expect([line({ call_kind: "demo" }), line({})]).toEqual(["Demo booking", ""]);
});
