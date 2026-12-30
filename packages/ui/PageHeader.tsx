// The head of a console page: where it sits (Breadcrumbs), its title, a line of figures beside the
// title or the day and place above it, a record's initials, badges and facts where the page is one, the page's actions at the right, and its tabs beneath. Every page has it, so
// every page reads alike.
//
//   <PageHeader title={copy.title} meta={copy.count(rows.length)} actions={<Button …>{copy.add}</Button>} />

import { createContext, type ReactNode, type Ref } from "react";
import { classes } from "./classes.ts";
import styles from "./page-header.module.css";
import { typeLook } from "./type.ts";
import { WholeWords } from "./WholeWords.tsx";

/** A title with no letter in it: a client's number, where they have given no name. */
const isNumber = (title: ReactNode): boolean => typeof title === "string" && !/\p{L}/u.test(title);

/** A word that may not fit a phone's line at the title's own size beside an action: "Technicians", "Purchasing". */
const hasLongWord = (title: ReactNode): boolean => typeof title !== "string" || /\S{9}/.test(title);

/** The most ems the title's font takes for each of these letters; any other capital takes 0.72, and the rest 0.6. */
const EMS: readonly (readonly [letters: string, ems: number])[] = [
  ["ijl", 0.3],
  ["ft", 0.38],
  ["r", 0.4],
  ["I", 0.43],
  ["cszvyL", 0.53],
  ["gxJ", 0.55],
  ["ae", 0.56],
  ["koFT", 0.58],
  ["hnu", 0.59],
  ["EZ", 0.6],
  ["CPSVY", 0.65],
  ["ABKRX", 0.68],
  ["Mw", 0.82],
  ["m", 0.89],
  ["W", 0.95],
];
const emsOf = (letter: string): number =>
  EMS.find(([letters]) => letters.includes(letter))?.[1] ?? (/\p{Lu}/u.test(letter) ? 0.72 : 0.6);

/** How many ems wide the title's longest word is; a number, never broken, is one. */
function widestOf(title: ReactNode): number {
  if (typeof title !== "string") return 6.4;
  const words = isNumber(title) ? [title] : title.split(/\s+/);
  return Math.max(...words.map((word) => Array.from(word).reduce((ems, letter) => ems + emsOf(letter), 0)));
}

/** The page's title, as its head shows it, for a panel beneath to know it is titled the same (./Panel.tsx). */
export const PageTitle = createContext<ReactNode>(null);

export function PageHeader({
  title,
  titleRef,
  mark,
  beside,
  meta,
  under,
  over,
  actions,
  crumbs,
  tabs,
  className,
}: {
  readonly title: ReactNode;
  /** The heading, which takes the keyboard as another page opens. */
  readonly titleRef?: Ref<HTMLHeadingElement>;
  /** Before the title, as a client's initials. */
  readonly mark?: ReactNode;
  /** Beside the title, before its figures: a record's badges. */
  readonly beside?: ReactNode;
  /** Figures beside the title, or beneath it where there is no room: a count or a week; never a sentence. */
  readonly meta?: ReactNode;
  /** A line beneath the title: a record's facts, side by side. */
  readonly under?: ReactNode;
  /** A small line above the title, the day and the place, where the title is a sentence on them. */
  readonly over?: ReactNode;
  /** The page's own actions, at the right. */
  readonly actions?: ReactNode;
  /** Where the page sits, above the title. */
  readonly crumbs?: ReactNode;
  /** The page's tabs, beneath. */
  readonly tabs?: ReactNode;
  readonly className?: string | undefined;
}) {
  return (
    <div className={classes(styles.header, className)}>
      {crumbs}
      <div
        className={styles.row}
        ref={(row) => {
          row?.style.setProperty("--local-ems", String(widestOf(title)));
        }}
      >
        <div className={styles.lead}>
          {mark}
          <div className={styles.heading}>
            {over !== undefined && over !== null && <span className={typeLook("secondary", styles.over)}>{over}</span>}
            <h1
              className={typeLook(
                "page",
                classes(styles.title, isNumber(title) && styles.number, hasLongWord(title) && styles.long),
              )}
              ref={titleRef}
              tabIndex={-1}
            >
              <span className={styles.words}>{typeof title === "string" ? <WholeWords text={title} /> : title}</span>
            </h1>
            {beside !== undefined && beside !== null && <span className={styles.beside}>{beside}</span>}
            {meta !== undefined && meta !== null && <span className={typeLook("secondary", styles.meta)}>{meta}</span>}
            {under !== undefined && under !== null && <span className={typeLook("body", styles.under)}>{under}</span>}
          </div>
        </div>
        {actions !== undefined && <div className={styles.actions}>{actions}</div>}
      </div>
      {tabs}
    </div>
  );
}
