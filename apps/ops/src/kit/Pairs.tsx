// The kit's before-and-after pair (@maneman/ui/ComparePair) in each of its states, with made-up pictures.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { CompareLarge, ComparePair } from "@maneman/ui/ComparePair";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Panel } from "@maneman/ui/Panel";
import { useState } from "react";
import { kit as words } from "../content/kit.ts";
import styles from "./kit.module.css";
import { faceWithHair, faceWithout } from "./PairDrawings.tsx";

/** A try-on's before and after, pressed to see the two large; one with its look deleted, and one with neither left. */
export function Pairs() {
  const [both] = useState(() => ({
    before: { src: faceWithout(), alt: words.pair.before, name: words.pair.before },
    after: {
      src: faceWithHair(),
      ...{ alt: words.pair.after, name: words.pair.after },
    },
  }));
  const [large, setLarge] = useState(false);
  const gone = (what: string) => ({ icon: ACTION_ICONS.eyeOff, gone: what });
  const { label, dates, caption, noPhoto, noLook, title } = words.pair;
  return (
    <Panel titleId="kit-pair" title={title}>
      <div className={styles.pairs}>
        <ComparePair
          {...both}
          caption={caption}
          aside={dates[0]}
          open={{
            label,
            onOpen: () => {
              setLarge(true);
            },
          }}
        />
        <ComparePair before={both.before} after={gone(noLook)} caption={caption} aside={dates[1]} />
        <ComparePair before={gone(noPhoto)} after={gone(noLook)} aside={dates[2]} />
      </div>
      {large && (
        <FormDrawer
          title={title}
          onClose={() => {
            setLarge(false);
          }}
        >
          <CompareLarge {...both} label={label} valueText={words.pair.at} caption={caption} />
        </FormDrawer>
      )}
    </Panel>
  );
}
