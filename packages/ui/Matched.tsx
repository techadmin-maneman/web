// A name found by what was typed, the letters that match in the heavier weight: a search's results (./SearchMenu.tsx)
// and a long list's rows (./PickList.tsx).

import { strong } from "./type.ts";

/** Where the words stand in the name, whatever their capitals; -1 where nothing was typed, or they are not in it. */
const placeOf = (name: string, words: string): number =>
  words === "" ? -1 : name.toLowerCase().indexOf(words.toLowerCase());

export function Matched({ name, typed }: { readonly name: string; readonly typed: string }) {
  const words = typed.trim();
  const at = placeOf(name, words);
  if (at === -1) return name;
  return (
    <>
      {name.slice(0, at)}
      <span className={strong}>{name.slice(at, at + words.length)}</span>
      {name.slice(at + words.length)}
    </>
  );
}
