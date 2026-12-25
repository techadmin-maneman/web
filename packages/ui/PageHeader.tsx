// The head of a console page: where it sits (Breadcrumbs), its title, a line of figures beneath the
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

/** The class for the room a title's longest word needs at the title's own size, in letters: an "m" or a "w" is two. */
function lengthOf(title: ReactNode): string | undefined {
  if (typeof title !== "string") return styles.eleven;
  const letters = (word: string) => word.length + (word.match(/[mw]/gi) ?? []).length;
  const longest = Math.max(...title.split(/\s+/).map(letters));
  if (longest > 10) return styles.eleven;
  if (longest === 10) return styles.ten;
  return longest < 8 ? styles.short : undefined;
}

/** The page's title, as its head shows it, for a panel beneath to know it is titled the same (./Panel.tsx). */
export const PageTitle = createContext<ReactNode>(null);

export function PageHeader({
  title,
  titleRef,
  smallTitle,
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
  /** On a phone, small for words in a name's place or a long word, smaller for the longest; long, a long word only on a short line. */
  readonly smallTitle?: "long" | "small" | "smaller" | undefined;
  /** Before the title, as a client's initials. */
  readonly mark?: ReactNode;
  /** Beside the title, before its figures: a record's badges. */
  readonly beside?: ReactNode;
  /** Figures on a line beneath the title, a count or a week; never a sentence. */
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
  const small = smallTitle === "long" && !hasLongWord(title) ? undefined : smallTitle;
  return (
    <div className={classes(styles.header, className)}>
      {crumbs}
      <div className={styles.row}>
        <div className={styles.lead}>
          {mark}
          <div className={styles.heading}>
            {over !== undefined && over !== null && <span className={typeLook("secondary", styles.over)}>{over}</span>}
            <h1
              className={typeLook(
                "page",
                classes(
                  styles.title,
                  isNumber(title) && styles.number,
                  smallTitle === "long" && lengthOf(title),
                  small && styles[small],
                ),
              )}
              ref={titleRef}
              tabIndex={-1}
            >
              {typeof title === "string" ? <WholeWords text={title} /> : title}
            </h1>
            {beside !== undefined && beside !== null && <span className={styles.beside}>{beside}</span>}
            {meta !== undefined && meta !== null && <span className={typeLook("body", styles.meta)}>{meta}</span>}
            {under !== undefined && under !== null && <span className={typeLook("body", styles.under)}>{under}</span>}
          </div>
        </div>
        {actions !== undefined && <div className={styles.actions}>{actions}</div>}
      </div>
      {tabs}
    </div>
  );
}
