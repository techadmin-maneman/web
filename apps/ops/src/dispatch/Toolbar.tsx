// Beneath the board's head at a desk (./DispatchScreen.tsx; a phone has ./PhoneTools.tsx): the visits by kind, a chip
// each with its look, the key to a visit nobody is on and a search for one row among many. The chips and the search
// narrow what is drawn only: each day's figures stay the day's own.

import { Legend, LegendMark } from "@maneman/ui/Legend";
import { SearchInput } from "@maneman/ui/SearchInput";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { ToggleGroup } from "@maneman/ui/ToggleGroup";
import { Toolbar as SharedToolbar } from "@maneman/ui/Toolbar";
import { dispatch, tasks } from "../content.ts";
import { BOARD_KINDS, KIND_LOOKS, type BoardKind } from "./kinds.ts";
import styles from "./toolbar.module.css";

interface Props {
  /** Whether the day is shown, whose visits a nobody's key is to. */
  readonly day: boolean;
  readonly find: string;
  readonly onFind: (text: string) => void;
  /** The kind of visit shown, or all. */
  readonly kind: BoardKind;
  readonly onKind: (kind: BoardKind) => void;
}

export function Toolbar({ day, find, onFind, kind, onKind }: Props) {
  const copy = dispatch.tools;
  return (
    <SharedToolbar
      label={copy.label}
      className={styles.tools}
      end={<SearchInput label={copy.find} value={find} onChange={onFind} />}
    >
      <ToggleGroup className={styles.kinds} label={dispatch.kinds.label}>
        {BOARD_KINDS.map((each) => (
          <ToggleButton
            key={each}
            pressed={kind === each}
            onClick={() => {
              onKind(each);
            }}
          >
            <span className={styles.kind}>
              {each !== "all" && <LegendMark look={KIND_LOOKS[each]} />}
              {dispatch.kinds[each]}
            </span>
          </ToggleButton>
        ))}
      </ToggleGroup>
      {day && (
        <Legend label={copy.key} items={[{ key: "nobody", look: "nobody", name: tasks.groups.unassigned_visit }]} />
      )}
    </SharedToolbar>
  );
}
