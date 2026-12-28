// Who a chat is with, as every screen of the console names them: the client, or, for one with no name, their number; on
// Instagram, which gives none, their account (docs/decisions/0414-instagram-in-the-inbox.md).

import { hasName } from "@rules/lib/person-name.ts";
import { careFirst } from "../content/care-first.ts";
import { calledOf } from "./called.ts";

/** What names a chat, as the API answers it. */
interface Named {
  readonly person: { readonly name: string } | null;
  readonly mobile: string;
  /** Their account's name on Instagram, "" for one with none; null off it. */
  readonly instagram: string | null;
}

/** Their account's name on Instagram, or that it is one there. */
export const accountOf = (name: string): string => (name === "" ? careFirst.unnamed : name);

/** Whether the chat is named by its account: nobody's, or a client's who has given no name. */
export const isByAccount = ({ person, instagram }: Named): boolean =>
  instagram !== null && !hasName(person?.name ?? "");

export const nameIn = (chat: Named): string =>
  chat.instagram !== null && isByAccount(chat)
    ? accountOf(chat.instagram)
    : calledOf(chat.person?.name ?? "", chat.mobile);
