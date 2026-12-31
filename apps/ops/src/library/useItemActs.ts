// What may be done with a library item from its drawer, one at a time, and what came of the last press.

import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { library as copy } from "../content/library.ts";
import { saveBlob } from "@maneman/web-kit/save-blob";
import { saysFirst, sendOver } from "./changing.ts";
import { libraryApi, type Item, type Role } from "./library-api.ts";

type Change = Parameters<typeof sendOver>[1];

export interface Came {
  readonly tone: "bad" | "warning";
  readonly words: string;
  /** "used" where kinds of call use it, so it is not retired: said at the foot, with the kinds. */
  readonly why?: "used";
}
const USED: Came = { tone: "bad", words: "", why: "used" };

const given = (id: string, role: Role): Change => ({
  write: (revision) => libraryApi.set(id, { revision, role }),
  isIn: (now) => now.role === role,
  sets: "role",
});

export function useItemActs(props: {
  readonly item: Item;
  /** The item as it now stands. */
  readonly onItem: (item: Item) => void;
  /** Its drawer is done with: closed, and the words said on the page. */
  readonly onDone: (words: string) => void;
}) {
  const { item, onItem, onDone } = props;
  const [came, setCame] = useState<Came | null>(null);
  const [busy, once] = useOneAtATime();
  // Its drawer's buttons wait on one another, wherever in it they stand.
  const pressed = usePressed(busy);
  const today = () => todayInIndia(apiNow());

  /** Sends a change and shows the item as it then stands: null where it was not made, and `say` is told why. */
  const change = async (what: Change, say: (why: Came) => void): Promise<Item | null> => {
    const sent = await sendOver(item, what);
    const now = sent.ok ? sent.item : sent.now;
    if (now !== null) onItem(now);
    if (sent.ok) return sent.item;
    if (sent.failure.code === "in_use" && now !== null && now.used_by.length > 0) say(USED);
    else if (sent.first === null) say({ tone: "bad", words: errorText(copy.errors, sent.failure) });
    else say({ tone: "warning", words: saysFirst(sent.first, today()) });
    return null;
  };
  /**
   * A row's change or a question's, which says its own refusal. One in use says so at the drawer's foot instead, with
   * the kinds that use it.
   */
  const set = async (what: Change, done: string | null = null): Promise<string | null> => {
    let why: string | null = null;
    setCame(null);
    const made = await change(what, (refused) => {
      if (refused.why === "used") setCame(refused);
      else why = refused.words;
    });
    if (made !== null && done !== null) onDone(done);
    return why;
  };
  const press = (what: Change, done: ((made: Item) => string) | null) =>
    once(async () => {
      setCame(null);
      const made = await change(what, setCame);
      if (made !== null && done !== null) onDone(done(made));
    });
  const { id } = item;
  return {
    ...{ came, busy, pressed },
    rename: (typed: string): Promise<string | null> => {
      const name = typed.trim();
      if (name === "") return Promise.resolve(copy.errors.name ?? "");
      const write = (revision: string) => libraryApi.set(id, { revision, name });
      return set({ write, isIn: (now) => now.name === name, sets: "name" });
    },
    /** One out of Prices is asked first. */
    giveRole: (role: Role) => set(given(id, role)),
    check: () =>
      press({ write: (revision) => libraryApi.check(id, revision) }, (made) =>
        copy.stillRight.done(made.due_at, today()),
      ),
    goBack: (version: number) => set({ write: (revision) => libraryApi.goBack(id, revision, version) }),
    /** Says which kinds use it, as they are known to. */
    sayUsed: () => {
      setCame(USED);
    },
    retire: () =>
      set(
        { write: (revision) => libraryApi.retire(id, revision), isIn: (now) => now.retired !== null },
        copy.retire.done,
      ),
    restore: () =>
      press(
        { write: (revision) => libraryApi.restore(id, revision), isIn: (now) => now.retired === null },
        () => copy.restore.done,
      ),
    download: (version: number, name: string) =>
      once(async () => {
        setCame(null);
        const answer = await libraryApi.original(id, version);
        if (answer.ok) saveBlob(name, answer.body);
        else {
          const words =
            answer.code === "not_found" ? copy.fileMissing(item.used_by.length > 0) : errorText(copy.errors, answer);
          setCame({ tone: "bad", words });
        }
      }),
  };
}
export type ItemActs = ReturnType<typeof useItemActs>;
