// The client app's two forms that open another page once they are sent, and a person who goes elsewhere before the
// answer comes: they are left where they are, and told what they would have been shown.

import { act, createElement, type FunctionComponent } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, type Me } from "../../apps/app/src/api.ts";
import { booking, issues, questions } from "../../apps/app/src/content.ts";
import { RaiseScreen } from "../../apps/app/src/issues/RaiseScreen.tsx";
import { QuestionsScreen } from "../../apps/app/src/questions/QuestionsScreen.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import { forgetSaid, hearSaid, saidNow } from "../../packages/ui/say.ts";

const me = { questions: { stage: false, remedies: false, skin: true } } as unknown as Me;
let answer: (value: never) => void;
const coming = () => new Promise<never>((resolve) => (answer = resolve));

/** The form drawn, and `label` pressed on it; what the API answers then comes, once the person has left if they do. */
async function sends(form: FunctionComponent, label: string, came: unknown, leaves: boolean): Promise<void> {
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  const session = { me, offline: false, refresh: vi.fn(), reread: vi.fn(), logOut: vi.fn() };
  await act(async () => {
    root.render(createElement(SessionContext, { value: session }, createElement(form)));
    await Promise.resolve();
  });
  const words = page.querySelector("textarea");
  if (words !== null) {
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(words, "The edge lifts");
      words.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const button = [...page.querySelectorAll("button")].find((each) => each.textContent === label);
  await act(async () => {
    button?.click();
    await Promise.resolve();
  });
  if (leaves) {
    act(() => {
      root.unmount();
    });
    window.history.replaceState(null, "", "/profile");
  }
  await act(async () => {
    answer(came as never);
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
  if (!leaves) {
    act(() => {
      root.unmount();
    });
  }
  page.remove();
}

const FILED = { ok: true, body: { reference: "MM-ISS-0042" } };
const REFUSED = { ok: false, status: 500, code: "internal" };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  forgetSaid();
  hearSaid();
  vi.spyOn(api, "visits").mockReturnValue(new Promise(() => undefined));
  vi.spyOn(api, "reportProblem").mockImplementation(coming);
  vi.spyOn(api, "answerHairQuestions").mockImplementation(coming);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("opens the issue in the form's place, and moves nobody who has left it", async () => {
  window.history.replaceState(null, "", "/visits/issues/new?about=fit_guarantee");
  const entries = window.history.length;
  await sends(RaiseScreen, issues.raise.send, FILED, false);
  expect([window.location.pathname, window.history.length]).toEqual(["/visits/issues/MM-ISS-0042", entries]);

  window.history.replaceState(null, "", "/visits/issues/new?about=fit_guarantee");
  await sends(RaiseScreen, issues.raise.send, FILED, true);
  expect(window.location.pathname).toBe("/profile");
});

it.each([
  ["was refused", { ...REFUSED, status: 400, fields: ["text"] }, issues.raise.failed],
  ["had no answer", REFUSED, booking.notChecked],
])("tells a person who left that the report %s", async (_, came, words) => {
  window.history.replaceState(null, "", "/visits/issues/new?about=fit_guarantee");
  await sends(RaiseScreen, issues.raise.send, came, true);
  expect(saidNow()).toMatchObject({ words, tone: "failed" });
});

it("opens Home once the questions are sent, saying so, and moves nobody who has left them", async () => {
  window.history.replaceState(null, "", "/questions");
  await sends(QuestionsScreen, questions.send, { ok: true, body: {} }, false);
  expect([window.location.pathname, saidNow()?.words]).toEqual(["/", questions.sent[0]]);

  window.history.replaceState(null, "", "/questions");
  await sends(QuestionsScreen, questions.send, REFUSED, true);
  expect([window.location.pathname, saidNow()?.words]).toEqual(["/profile", questions.failed]);
});
