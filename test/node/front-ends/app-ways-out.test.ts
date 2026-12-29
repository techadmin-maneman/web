// The client app's links to WhatsApp and its refusals each have one look: a button with WhatsApp's mark that leaves the
// app open behind it (apps/app/src/lib/WhatsAppButton.tsx), and an error drawn by packages/ui.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const SCREENS = execFileSync("git", ["ls-files", "--", "apps/app/src/*.tsx"], { encoding: "utf8" })
  .split("\n")
  .filter((file) => file !== "")
  .map((file) => [file, readFileSync(file, "utf8")] as const);

/** Every element that opens a chat, from its name to where its address is given. */
const chats = SCREENS.flatMap(([file, code]) =>
  [...code.matchAll(/href=\{whatsapp(?:With|Chat)\(/g)].map(({ index }) => {
    const before = code.slice(0, index);
    const opened = [...before.matchAll(/<(WhatsAppButton|ListRow|TextLink|ButtonLink|Link|a)\b/g)].at(-1);
    return { file, element: opened?.[1] ?? "", props: before.slice(opened?.index) };
  }),
);

it("opens every chat outside the app, from the one button, a row, or a link in a sentence that says so", () => {
  expect(chats.length).toBeGreaterThan(15);
  const wrong = chats.filter(
    ({ element, props }) =>
      element !== "WhatsAppButton" &&
      !(element === "ListRow" && props.includes("BRAND_MARKS.whatsapp")) &&
      !(element === "TextLink" && /\bnewTab\b/.test(props)),
  );
  expect(wrong).toEqual([]);
});

/** What is said at once and is no refusal of a press, and why it is drawn where it is. */
const SAID_AT_ONCE: Readonly<Record<string, string>> = {
  "apps/app/src/booking/steps/OutcomeSteps.tsx": "the whole screen: the time was let go",
  "apps/app/src/booking/steps/PayStep.tsx": "a notice with a title, at the review's head: the payment failed",
  "apps/app/src/home/ReadFailed.tsx": "a card of Home's, with its own way to try again",
  "apps/app/src/login/MobileScreen.tsx": "why the client was signed out",
  "apps/app/src/refer/ShareSteps.tsx": "a card with its own way to try again",
};

it("draws no refusal by hand", () => {
  const drawn = SCREENS.filter(([, code]) => code.includes('role="alert"')).map(([file]) => file);
  expect(drawn).toEqual(Object.keys(SAID_AT_ONCE));
});
