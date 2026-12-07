// An item's name as Kit draws it: in the language chosen, no code or size in it broken over two lines ("T-0006", "6 inch").

import { WholeWords } from "@maneman/ui/WholeWords";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { sayKnown } from "../lang/index.ts";

export const ItemName = ({ name }: { readonly name: string }) => <WholeWords text={keptWhole(sayKnown(name))} />;
