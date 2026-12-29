// A screen's head in the two apps: Back where there is one, the title and a line beneath it, and one button at the end. As
// the title scrolls away a white bar keeps Back, the title, small, and the button in view: the same two buttons, so the
// keyboard and a screen reader meet each once, and the title once. It stands first in what scrolls.
//
//   <ScreenHead size="page" title={copy.payments} line={copy.toPay(2)} back="/profile" />

import { ICONS } from "@maneman/brand/icons";
import { useEffect, useRef, useState, type ReactNode, type Ref, type RefObject } from "react";
import { classes } from "./classes.ts";
import { IconButton } from "./IconButton.tsx";
import { typeLook } from "./type.ts";
import { DISMISS } from "./words.ts";
import styles from "./screen-head.module.css";

/** Whether the title has scrolled out of sight above the bar, whatever scrolls them: the window, or an app's frame. */
function useAway(bar: RefObject<Element | null>, title: RefObject<Element | null>): boolean {
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (title.current === null || typeof IntersectionObserver === "undefined") return undefined;
    const seen = new IntersectionObserver((entries) => {
      const last = entries.at(-1);
      const top = bar.current?.getBoundingClientRect().top;
      if (last === undefined || top === undefined) return;
      setAway(!last.isIntersecting && last.boundingClientRect.bottom <= top);
    });
    seen.observe(title.current);
    return () => {
      seen.disconnect();
    };
  }, [bar, title]);
  return away;
}

export function ScreenHead(props: {
  /** None where the page's own first heading names it, as a person's name does. */
  readonly title?: string | undefined;
  /** Beneath the title, where it does not say enough. */
  readonly line?: ReactNode;
  /** What Back does, or the page it goes to where they came from none; none on a tab's own page. */
  readonly back?: (() => void) | string | undefined;
  /** Back's name, where the app is not in English. */
  readonly backLabel?: string;
  /** One button, 48 px, or a pair of them. */
  readonly end?: ReactNode;
  readonly endsInPair?: boolean;
  /** A tab's own page, or one under it. */
  readonly size: "tab" | "page";
  /** The heading, for a screen that gives it the keyboard as it opens. */
  readonly headingRef?: Ref<HTMLHeadingElement>;
}) {
  const { title, line, back, end } = props;
  const bar = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const away = useAway(bar, words);
  return (
    <>
      <div ref={bar} className={styles.bar} data-away={away ? "" : undefined}>
        {back !== undefined && (
          <IconButton
            d={ICONS.back}
            label={props.backLabel ?? DISMISS.back}
            data-leaves=""
            {...(typeof back === "string" ? { to: back, goesBack: true } : { onClick: back })}
          />
        )}
        <span className={typeLook("card", styles.small)} aria-hidden="true" data-cut-end="">
          {title}
        </span>
        {end !== undefined && <div className={styles.end}>{end}</div>}
      </div>
      <div
        ref={words}
        className={classes(
          styles.words,
          back !== undefined && styles.afterBack,
          end !== undefined && (props.endsInPair === true ? styles.beforePair : styles.beforeEnd),
        )}
      >
        {title !== undefined && (
          <h1
            ref={props.headingRef}
            className={typeLook(props.size === "tab" ? "page" : "section", styles.title)}
            tabIndex={-1}
          >
            {title}
          </h1>
        )}
        {line !== undefined && <p className={typeLook("secondary", styles.line)}>{line}</p>}
      </div>
    </>
  );
}
