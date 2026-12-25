// The console's menu as the library page draws it (./page.tsx): one entry current, its own pages in it.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import type { ReactNode } from "react";
import { PopoverItem } from "../Popover.tsx";
import { FOLDS, NavAccount, NavButton, NavGroup, NavItem, NavSubItem, NavSubItems, SideNav } from "../SideNav.tsx";
import { Mark, Wordmark } from "../Mark.tsx";
import styles from "./library-page.module.css";
import { FRAME } from "./page-words.ts";
import { nothing, Stage } from "./sample.tsx";
import { PEOPLE, STATES } from "./words.ts";

const here = "#library";

export const ICONS_OF = [
  ACTION_ICONS.house,
  ACTION_ICONS.listChecks,
  ACTION_ICONS.squareKanban,
  ACTION_ICONS.user,
] as const;

/** The menu's entries, the one named current; its own pages stand in it. */
export const navItems = (current: string, pages?: ReactNode) =>
  FRAME.items.map((item, at) => (
    <NavItem
      key={item.name}
      to={here}
      icon={ICONS_OF[at] ?? ACTION_ICONS.user}
      name={item.name}
      current={item.name === current}
      count={item.count}
      urgent={"urgent" in item}
    >
      {item.name === current && pages}
    </NavItem>
  ));

const messages = navItems(
  FRAME.items[2].name,
  <NavSubItems label={FRAME.items[2].name}>
    {FRAME.people.map((name, at) => (
      <NavSubItem key={name} to={here} name={name} current={at === 1} />
    ))}
  </NavSubItems>,
);

export const nav = (folded: boolean) => (
  <Stage tall>
    <SideNav
      open
      folded={folded}
      label={folded ? STATES.folded : FRAME.nav}
      head={
        <>
          <Mark className={styles.navMark} />
          <span className={FOLDS}>
            <Wordmark className={styles.navBrand} />
          </span>
        </>
      }
      foot={
        <>
          <NavButton
            icon={ACTION_ICONS.panelLeft}
            name={folded ? FRAME.unfold : FRAME.fold}
            expanded={!folded}
            onClick={nothing}
          />
          <NavAccount
            label={`${FRAME.account}, ${PEOPLE.karan}`}
            initials="KB"
            name={PEOPLE.karan}
            detail={FRAME.signedIn}
          >
            {(close) => <PopoverItem onClick={close}>{FRAME.signOut}</PopoverItem>}
          </NavAccount>
        </>
      }
    >
      <NavGroup label={FRAME.groups[0]}>{messages.slice(0, 2)}</NavGroup>
      <NavGroup label={FRAME.groups[1]}>{messages.slice(2)}</NavGroup>
    </SideNav>
  </Stage>
);
