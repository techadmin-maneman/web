// A call made to us put in as it is kept (docs/decisions/0470-calls-to-us.md), for the tests of all that reads one.

import { env } from "cloudflare:workers";
import { after, PERSON, run } from "./someone-to-call.ts";

export const TALK = [
  { who: "assistant", said: "Hello, how can I help?" },
  { who: "person", said: "How is it fitted?" },
];

const FIELDS = {
  person_id: PERSON,
  result: "done",
  seconds: 40,
  transcript: JSON.stringify(TALK),
  note: "Asked how it is fitted" as string | null,
  answers: "{}",
  passed: null as string | null,
  told_problem: 0,
  call_back_at: null as string | null,
  kind_version: null as number | null,
  score_now: null as number | null,
  judged: null as string | null,
  broken_now: 0,
};

/** `at`: the minutes after NOW they rang, a minute before it ended; `read`: those it was read after it ended. */
export async function keptToUs(
  id: string,
  { at = 0, read = 2, ...more }: Partial<typeof FIELDS> & { readonly at?: number; readonly read?: number } = {},
): Promise<void> {
  const row = { ...FIELDS, ...more };
  const [rang, ended, settled] = [after(at), after(at + 1), after(at + 1 + read)].map((when) => when.toISOString());
  const kept = {
    ...{
      id,
      made_to_us: 1,
      state: "ended",
      tries: 1,
      tries_most: 1,
      due_at: rang,
      placed_at: rang,
      first_placed_at: rang,
    },
    ...{ provider: "bolna", provider_call_id: `at-${id}`, created_at: rang, ended_at: ended, settled_at: settled },
    ...{ kind_id: "calls_to_us", ...row },
  };
  const names = Object.keys(kept);
  await env.DB.prepare(`INSERT INTO calls (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`)
    .bind(...Object.values(kept))
    .run();
}

/** One heard of and not yet read, from `mobile`, or from no number that is known. */
export const heardToUs = (id: string, mobile: string | null, at = 0) =>
  run(
    `INSERT INTO calls_to_us (id, provider, provider_call_id, mobile_e164, heard_at, ask_at)
     VALUES (?1, 'bolna', 'at-' || ?1, NULLIF(?2, ''), ?3, ?3)`,
    ...[id, mobile ?? "", after(at).toISOString()],
  );
