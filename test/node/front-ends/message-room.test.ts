// A new version's message stands at the foot of the window until it is answered (packages/ui/message-place.ts), so every
// page of the phone apps says where its own end is, or its foot. One that does not is under the message for good: named
// here, with why nothing of it can be.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Pages that say neither, and why the message lies over nothing pressed there. */
const CLEAR: Readonly<Record<string, string>> = {
  "apps/app/src/App.tsx": "a spinner, with no message drawn",
  "apps/app/src/frame/ErrorBoundary.tsx": "one line and its button, in the middle of the window",
  "apps/app/src/frame/LoadFailed.tsx": "one line and its button, with no message drawn",
  "apps/app/src/login/CodeScreen.tsx": "signed out, with no message drawn",
  "apps/app/src/login/HelpScreen.tsx": "signed out, with no message drawn",
  "apps/app/src/login/MobileScreen.tsx": "signed out, with no message drawn",
  "apps/tech/src/App.tsx": "signed out, with no message drawn; its pages with tabs are marked there",
  "apps/tech/src/frame/ErrorBoundary.tsx": "one line and its button, at the top of the window",
  "apps/tech/src/kit/KitScreens.tsx": "in the page with tabs, marked in App.tsx",
  "apps/tech/src/me/MeScreen.tsx": "in the page with tabs, marked in App.tsx",
  "apps/tech/src/schedule/ScheduleScreen.tsx": "in the page with tabs, marked in App.tsx",
  "apps/tech/src/today/TodayScreen.tsx": "in the page with tabs, marked in App.tsx",
};

const PAGES = execFileSync("git", ["ls-files", "--", "apps/app/src/*.tsx", "apps/tech/src/*.tsx"], { encoding: "utf8" })
  .split("\n")
  .filter((file) => file !== "" && readFileSync(file, "utf8").includes("<main"));

const marked = (file: string) => /data-page-(end|foot)=""/.test(readFileSync(file, "utf8"));

describe("a page of the phone apps", () => {
  it.each(PAGES.filter((file) => !(file in CLEAR)))("%s says where its end or its foot is", (file) => {
    expect(marked(file)).toBe(true);
  });

  it("is named as clear only while it is a page", () => {
    expect(Object.keys(CLEAR).filter((file) => !PAGES.includes(file))).toEqual([]);
  });
});
