// The agents a provider holds for us, one for each kind of call (docs/decisions/0457-an-agent-for-each-kind-of-call.md),
// behind one interface. Each method is one outside call, so whoever keeps them can stop after any and go on later.

import type { AgentSpec, ReadByKind } from "../../policy/call-agents.ts";

/**
 * What one outside call came to. `busy` and `unreachable` may go well later; one `refused` needs somebody to look, and
 * `key_refused` is of our key, whatever was asked.
 */
export type Answered<Value> =
  | { readonly state: "done"; readonly value: Value }
  | { readonly state: "refused"; readonly code: string }
  | { readonly state: "gone" | "busy" | "unreachable" | "key_refused" };

/**
 * One of the changes that bring what calls are read for in step. `after` takes a question out: it waits until the new
 * words are live, and no call is open that went on the words it is of.
 */
export interface ResultChange {
  readonly name: string;
  readonly after: boolean;
  readonly run: () => Promise<Answered<null>>;
}

/** An agent of our own as the provider lists it: its name is ours, for this environment and one kind. */
interface AgentListed {
  readonly id: string;
  readonly kind: string;
}

export interface AgentKeeper {
  /** As CALLING_PROVIDER names it. */
  readonly name: string;
  /** All that is sent for an agent, in one text: the same text, and there is nothing to send. */
  carries(spec: AgentSpec): string;
  /** Those that bear our own name for this environment, and no other on the account. */
  list(): Promise<Answered<readonly AgentListed[]>>;
  make(spec: AgentSpec): Promise<Answered<string>>;
  /** Keeps its words as a version that no call goes by yet, and answers its ID. */
  save(id: string, spec: AgentSpec): Promise<Answered<string>>;
  /** Has every new call go by a version. One that rings goes on with its own. */
  goLive(id: string, version: string): Promise<Answered<null>>;
  /** What is still to change in what its calls are read for: none once it is in step. */
  resultChanges(id: string, version: ReadByKind): Promise<Answered<readonly ResultChange[]>>;
  /** The names of all a version has its calls read for, as `resultChanges` names them. It asks nothing of the provider. */
  asks(version: ReadByKind): readonly string[];
  /** What of its live words is not as we sent it, by the provider's own names; none where all is. */
  edited(id: string, spec: AgentSpec): Promise<Answered<readonly Edited[]>>;
  /** Takes away any address its calls are sent to as they end: we set none, and one set there may not be shown. */
  tellNobody(id: string): Promise<Answered<null>>;
  /** Deletes it, with every call the provider keeps of it. */
  remove(id: string): Promise<Answered<null>>;
  /** The numbers on the account, whoever answers them. */
  numbers(): Promise<Answered<readonly LineNumber[]>>;
  /** Whether two IDs are of one agent: the list of numbers may write them another way. */
  isSame(one: string, other: string): boolean;
  /** Has an agent answer a number, in place of any that did. */
  link(id: string, number: LineNumber): Promise<Answered<null>>;
  /** Has no agent answer a number. */
  unlink(number: LineNumber): Promise<Answered<null>>;
  /** Whether the account has an agent, ours or not: `gone` where it does not. */
  isThere(id: string): Promise<Answered<null>>;
}

/** A number on the account. */
export interface LineNumber {
  /** The provider's own ID of it. */
  readonly id: string;
  readonly number: string;
  /** The agent that answers it; null for none. */
  readonly agent: string | null;
}

/** One thing changed at the provider: where, and what it says there now. */
export interface Edited {
  /** By the provider's own name. */
  readonly part: string;
  /** Its words or figure, or the names alone of a setting that has more in it: that may hold somebody's key. */
  readonly now: string;
  /** The words of ours it holds, as we write them; left out where it holds none. */
  readonly ours?: { readonly part: "opening_en" | "opening_hi" | "words"; readonly text: string };
}
