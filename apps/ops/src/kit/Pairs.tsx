// The kit's before-and-after pair (@maneman/ui/ComparePair) in each of its states, with made-up pictures.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { CompareLarge, ComparePair } from "@maneman/ui/ComparePair";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Panel } from "@maneman/ui/Panel";
import { useState } from "react";
import { kit as words } from "../content/kit.ts";
import styles from "./kit.module.css";

/** A made-up face, with hair or without, as a picture the page can show. */
const face = (hair: string) =>
  URL.createObjectURL(
    new Blob(
      [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 100"><path fill="#d9d4cb" d="M0 0h80v100H0z"/>
          <path fill="#39506a" d="M8 100c0-18 14-24 32-24s32 6 32 24z"/><ellipse cx="40" cy="46" rx="19" ry="25" fill="#c9926f"/>${hair}</svg>`,
      ],
      { type: "image/svg+xml" },
    ),
  );

/** A try-on's before and after, pressed to see the two large; one with its look deleted, and one with neither left. */
export function Pairs() {
  const [both] = useState(() => ({
    before: { src: face(""), alt: words.pair.before, name: words.pair.before },
    after: {
      src: face('<path fill="#2b2320" d="M20 44c-2-18 6-26 20-26s22 8 20 26c-4-12-8-14-20-14s-16 2-20 14z"/>'),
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
