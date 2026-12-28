// What the agent that answers our line is told (src/policy/words-to-us.ts), with a number for Care and without one. Every
// word and number is made up.

import { expect, it } from "vitest";
import { agentOf, type AgentSpec } from "../../../src/policy/call-agents.ts";
import { newKind, type CallKindShape } from "../../../src/policy/call-kinds.ts";
import { CALL_RULES, type CallRules } from "../../../src/policy/call-rules.ts";

const CARE = "+919810000081";
const SHAPE: CallKindShape = {
  ...newKind("care"),
  opening_en: "Hello {{1}}, this is Asha.",
  opening_hi: "नमस्ते {{1}}, मैं आशा हूँ।",
  brief: "Help whoever calls.",
  voice: "asha",
  finds: [
    { key: "needed", name: "What they needed", type: "one_of", options: ["Service", "Payment"] },
    { key: "asked", name: "What they asked", type: "words" },
  ],
};

function specOf(rules: Partial<CallRules> = {}, kind = "calls_to_us"): AgentSpec {
  const made = agentOf(kind, SHAPE, [], { ...CALL_RULES, ...rules });
  if (made.state !== "made") throw new Error(made.state);
  return made.spec;
}
const textOf = ({ words }: AgentSpec) => words.map((part) => ("text" in part ? part.text : `<${part.slot}>`)).join("");

it("is told what to find out in its own words, as no call brings it a script or questions", () => {
  const text = textOf(specOf());
  expect(text).not.toMatch(/<script>|<questions>|Who you are calling/);
  expect(text).toContain("- What they needed: Service, Payment\n- What they asked");
  expect(text).toMatch(/# Who is calling\n[^]*<about>$/);
});

it("is told of nothing to find out where its kind finds out nothing", () => {
  const made = agentOf("calls_to_us", { ...SHAPE, finds: [] }, [], CALL_RULES);
  if (made.state !== "made") throw new Error(made.state);
  expect(textOf(made.spec)).not.toContain("# What to find out");
});

it("is told to say no price, whichever files its kind uses", () => {
  expect(textOf(specOf())).toMatch(/say no price and no range: the technician tells them at the demo/);
});

it("passes a caller on only where a call says Care are there, and else says the words ops set", () => {
  const spec = specOf({ care_number: CARE, away_en: "Care are out {now}.", away_hi: "Care अभी बाहर हैं।" });
  const text = textOf(spec);
  expect(spec.toUs).toMatchObject({ care_number: CARE, away_en: "Care are out {now}." });
  expect(text).toMatch(
    /Care now: <care>\n\nOnly where that says "there", [^\n]*transfer_call\.\nWhere it says anything else, or nothing, never use transfer_call/,
  );
  expect(text).toContain('English: "Care are out (now)."\nHindi: "Care अभी बाहर हैं।"');
  expect(text).not.toContain(CARE);
});

it("is told of no way to pass a caller on where Care have no number", () => {
  const spec = specOf();
  expect(spec.toUs?.care_number).toBeNull();
  expect(textOf(spec)).not.toMatch(/transfer_call|<care>/);
  expect(textOf(spec)).toContain(`English: "${CALL_RULES.away_en}"`);
});

it("changes no other agent, whatever ops set", () => {
  const other = specOf({ care_number: CARE, away_en: "Care are out." }, "service_due");
  expect(other).toEqual(specOf({}, "service_due"));
  expect(other).not.toHaveProperty("toUs");
});
