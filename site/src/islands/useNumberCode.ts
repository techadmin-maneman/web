// The WhatsApp code that proves the number typed, before a booking on the site or /try's gate acts on it. A form asks
// for the code once its fields are complete, shows the code's field, and once the code is entered sends what it acts
// on with the code's ID. A code is for the number it was sent to: another number needs its own. A number proved is
// kept for the tab with the name typed beside it, so /book starts from them, its code is not asked again while the
// API takes it, and a booking for it goes on into the app signed in (../lib/visitor.ts, ADR 0214).

import { CODE_TEXT } from "@rules/policy/one-time-code.ts";
import { useState } from "preact/hooks";
import { numberCode as words } from "../content/site.ts";
import { consentAnswer } from "../lib/analytics.ts";
import { provedVisitor } from "../lib/usage.ts";
import { forgetVisitor, proofFor as keptProofFor, rememberVisitor } from "../lib/visitor.ts";
import { askForNumberCode, verifyNumberCode, type Answer, type NumberCode, type NumberCodeVerify } from "../lib/api.ts";

/** The code sent, to the ten digits it went to and the name typed beside them, and whether it has been entered. */
interface Sent {
  readonly digits: string;
  readonly name: string;
  readonly codeId: string;
  readonly proved: boolean;
}

/** The line beneath the code's field for an answer that did not prove the number. */
function failureOf(answer: Answer<NumberCodeVerify>): string {
  if (!answer.ok) return answer.code === "code_expired" ? words.expired : words.failed;
  if (answer.body.verified) return "";
  const left = answer.body.attempts_left;
  return left === 0 ? words.expired : words.wrong(left);
}

export function useNumberCode() {
  const [sent, setSent] = useState<Sent | null>(null);
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  /** The code's ID once it has proved these digits, here or earlier in the tab; null until then. */
  function proofFor(digits: string): string | null {
    if (sent !== null && sent.digits === digits) return sent.proved ? sent.codeId : null;
    return keptProofFor(digits);
  }

  /** Whether a code went to these digits and waits to be entered. */
  function waitingFor(digits: string): boolean {
    return sent !== null && !sent.proved && sent.digits === digits;
  }

  /** Asks for a code to these digits, with the name typed beside them. */
  async function ask(digits: string, name: string, turnstileToken: string): Promise<Answer<NumberCode>> {
    const answer = await askForNumberCode({ mobile: digits, name, turnstile_token: turnstileToken });
    if (answer.ok) {
      setSent({ digits, name, codeId: answer.body.code_id, proved: false });
      setCode("");
      setFailure(null);
    }
    return answer;
  }

  /**
   * Checks the code typed: the code's ID once it proves the number, otherwise null and why beneath the field. The tab
   * keeps the number with `name`, the name as it now stands, or else the one typed as the code was asked. Only a form
   * that kept the person before their code gives `name`, so their lead is marked as proved (ADR 0391) and their key
   * asked for: what they did before the code is theirs from here (ADR 0390), unless they declined cookies.
   */
  async function confirm(name?: string): Promise<string | null> {
    if (sent === null || checking) return null;
    const typed = code.replace(/\D/g, "");
    if (!CODE_TEXT.test(typed)) {
      setFailure(words.incomplete);
      return null;
    }
    setChecking(true);
    const left = name === undefined ? undefined : { mobile: sent.digits, measured: consentAnswer() !== "denied" };
    const answer = await verifyNumberCode(sent.codeId, typed, left);
    setChecking(false);
    if (answer.ok && answer.body.verified) {
      if (answer.body.person_key !== undefined) provedVisitor(answer.body.person_key);
      setSent({ ...sent, proved: true });
      rememberVisitor({ name: name ?? sent.name, mobile: sent.digits, proof: sent.codeId });
      setFailure(null);
      return sent.codeId;
    }
    setFailure(failureOf(answer));
    return null;
  }

  /** Forgets the code, and the tab's, so the form asks for a new one: the API no longer takes it. */
  function forget(): void {
    setSent(null);
    setCode("");
    setFailure(null);
    forgetVisitor();
  }

  return { code, setCode, checking, failure, proofFor, waitingFor, ask, confirm, forget };
}
