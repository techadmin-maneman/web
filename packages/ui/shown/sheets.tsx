// The library page's sheets, drawers and menus (./LibraryPage.tsx). Each opens by its own name in the address, `?open=`.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "../Button.tsx";
import { CancelButton } from "../CancelButton.tsx";
import { ConfirmSheet } from "../ConfirmSheet.tsx";
import { DescriptionList } from "../DescriptionList.tsx";
import { Dialog } from "../Dialog.tsx";
import { Drawer } from "../Drawer.tsx";
import { DrawerButton } from "../DrawerButton.tsx";
import { FormActions } from "../FormActions.tsx";
import { FormDrawer } from "../FormDrawer.tsx";
import { PickerSheet } from "../PickerSheet.tsx";
import {
  Popover,
  PopoverChoice,
  PopoverGroup,
  PopoverHeading,
  PopoverItem,
  PopoverLink,
  PopoverNote,
} from "../Popover.tsx";
import { SearchMenu } from "../SearchMenu.tsx";
import { Sheet, SheetClose, SheetPanel } from "../Sheet.tsx";
import { ToggleButton } from "../ToggleButton.tsx";
import { typeLook } from "../type.ts";
import { FACTS, LISTS } from "./page-words.ts";
import { paymentsTable, WithView } from "./tables.tsx";
import styles from "./library-page.module.css";
import {
  focused,
  Kept,
  named,
  nothing,
  onCards,
  opening,
  over,
  PressedOpen,
  shown,
  touched,
  type Sample,
} from "./sample.tsx";
import { ACTS, DAYS, FIELDS, LONG_LINE, PEOPLE, SAID, STATES } from "./words.ts";

const people = [
  { key: "rohan", label: PEOPLE.rohan, detail: PEOPLE.area, onChoose: nothing },
  { key: "karan", label: PEOPLE.karan, detail: PEOPLE.otherArea, onChoose: nothing },
];

/** A search as the console's head holds it: a box of its own width, its results no wider. */
const searched = (typed: string, groups: Parameters<typeof SearchMenu>[0]["groups"]) => (
  <div className={styles.searched}>
    <SearchMenu open label={FIELDS.find} value={typed} onChange={nothing} groups={groups} none={SAID.none} />
  </div>
);

const cityMenu = () => (
  <Kept<string> start={FIELDS.cities[0]}>
    {(city, keep) => (
      <Popover look="field" align="start" icon={ACTION_ICONS.mapPin} label={`${FIELDS.city}: ${city}`} button={city}>
        {(close) => (
          <>
            {FIELDS.cities.map((each, at) => (
              <PopoverChoice
                key={each}
                chosen={each === city}
                detail={LISTS.orders[0].pieces[0].count + at}
                detailTone={at === 1 ? "warning" : "muted"}
                onClick={() => {
                  keep(each);
                  close();
                }}
              >
                {each}
              </PopoverChoice>
            ))}
          </>
        )}
      </Popover>
    )}
  </Kept>
);

const actsMenu = (look?: "box") => (
  <Popover label={ACTS.more} button={ACTS.more} align="start" {...(look === undefined ? {} : { look })}>
    {(close) => (
      <>
        <PopoverHeading>{PEOPLE.rohan}</PopoverHeading>
        <PopoverNote>{PEOPLE.area}</PopoverNote>
        <PopoverItem onClick={close}>{ACTS.book}</PopoverItem>
        <PopoverItem tone="danger" onClick={close}>
          {ACTS.remove}
        </PopoverItem>
        <PopoverLink href="#library">{ACTS.signOut}</PopoverLink>
      </>
    )}
  </Popover>
);

const saveOrCancel = (
  <>
    <Button variant="primary" size="small">
      {ACTS.save}
    </Button>
    <CancelButton onClick={nothing} />
  </>
);

const drawer = (wide: boolean) => (
  <Drawer
    titleId="library-drawer"
    title={DAYS.service}
    sub={PEOPLE.rohan}
    wide={wide}
    close={ACTS.close}
    onDismiss={nothing}
    foot={saveOrCancel}
  >
    {wide ? <WithView>{paymentsTable}</WithView> : <DescriptionList layout="ends" items={FACTS.items} />}
  </Drawer>
);

/** What a menu's panel holds. */
const IN_MENUS = ["PopoverGroup", "PopoverHeading", "PopoverNote", "PopoverItem", "PopoverLink"];

export const sheets: readonly Sample[] = onCards(IN_MENUS, [
  opening("Sheet", STATES.open, "sheet", () => (
    <Sheet labelledBy="library-sheet" onClose={nothing} onCancel={nothing}>
      <SheetClose onClose={nothing}>{ACTS.close}</SheetClose>
      <SheetPanel>
        <h2 className={typeLook("card")} id="library-sheet">
          {DAYS.service}
        </h2>
        <p>{LONG_LINE}</p>
        <Button variant="primary" size="action">
          {ACTS.next}
        </Button>
      </SheetPanel>
    </Sheet>
  )),
  ...shown("SheetPanel", [
    [
      STATES.rest,
      () => (
        <SheetPanel>
          <h2 className={typeLook("card")}>{DAYS.service}</h2>
          <p>{LONG_LINE}</p>
        </SheetPanel>
      ),
    ],
  ]),
  ...shown(
    "SheetClose",
    [
      ...focused(() => <SheetClose onClose={nothing}>{ACTS.close}</SheetClose>),
      [
        "Quiet",
        () => (
          <SheetClose quiet onClose={nothing}>
            {ACTS.close}
          </SheetClose>
        ),
      ],
    ],
    ["ink"],
  ),
  opening("PickerSheet", STATES.open, "picker-sheet", () => (
    <PickerSheet title={DAYS.start} onClose={nothing}>
      {(close) => (
        <div className={styles.row}>
          {[...DAYS.times, ...DAYS.laterTimes].map(({ id, label, open }) => (
            <ToggleButton key={id} pressed={id === "1000"} disabled={!open} onClick={close}>
              {label}
            </ToggleButton>
          ))}
        </div>
      )}
    </PickerSheet>
  )),
  opening("ConfirmSheet", "On navy", "question", () => (
    <ConfirmSheet
      title={SAID.refund}
      body={SAID.refundBody}
      yes={ACTS.yes}
      no={ACTS.no}
      onYes={nothing}
      onNo={nothing}
    />
  )),
  opening("ConfirmSheet", "On paper", "question-paper", () => (
    <ConfirmSheet
      onPaper
      title={SAID.refund}
      body={SAID.refundBody}
      yes={ACTS.yes}
      no={ACTS.no}
      onYes={nothing}
      onNo={nothing}
    />
  )),
  opening("Dialog", STATES.open, "dialog", () => (
    <Dialog labelledBy="library-dialog" className={styles.dialog ?? ""} canClose onDismiss={nothing}>
      <h2 className={typeLook("card")} id="library-dialog">
        {SAID.refund}
      </h2>
      <p>{SAID.refundBody}</p>
      <div className={styles.row}>
        <Button variant="primary" size="small">
          {ACTS.yes}
        </Button>
        <CancelButton onClick={nothing} />
      </div>
    </Dialog>
  )),
  opening("Drawer", STATES.open, "drawer", () => drawer(false)),
  opening("Drawer", "Wide", "drawer-wide", () => drawer(true)),
  opening("FormDrawer", STATES.open, "form-drawer", () => (
    <FormDrawer
      title={FACTS.service}
      sub={PEOPLE.rohan}
      onClose={nothing}
      foot={
        <Button variant="primary" size="small">
          {ACTS.add}
        </Button>
      }
    >
      <p>{LONG_LINE}</p>
    </FormDrawer>
  )),
  ...shown("DrawerButton", [
    ...touched(() => (
      <DrawerButton icon={ACTION_ICONS.plus} label={FACTS.service}>
        {() => <p>{LONG_LINE}</p>}
      </DrawerButton>
    )),
    [
      "The page’s main one",
      () => (
        <DrawerButton primary icon={ACTION_ICONS.plus} label={FACTS.service}>
          {() => <p>{LONG_LINE}</p>}
        </DrawerButton>
      ),
    ],
    [
      STATES.off,
      () => (
        <DrawerButton icon={ACTION_ICONS.plus} label={FACTS.service} waitsFor={SAID.waits}>
          {() => <p>{LONG_LINE}</p>}
        </DrawerButton>
      ),
    ],
  ]),
  ...shown("FormActions", [[STATES.rest, () => <FormActions>{saveOrCancel}</FormActions>]], ["card"]),
  ...shown("Popover", [
    ...touched(() => actsMenu()),
    ["As a field", cityMenu],
    ["As a box", () => actsMenu("box")],
    ...named("As a field", [over(cityMenu)]),
    ...named("As a box", [over(() => actsMenu("box"))]),
    [
      STATES.count,
      () => (
        <Popover label={ACTS.more} button={ACTS.more} look="box" count={3}>
          {() => <PopoverNote>{PEOPLE.area}</PopoverNote>}
        </Popover>
      ),
    ],
  ]),
  opening("Popover", STATES.open, "menu", () => <PressedOpen>{actsMenu()}</PressedOpen>),
  opening("PopoverChoice", STATES.open, "menu-choices", () => <PressedOpen>{cityMenu()}</PressedOpen>),
  ...shown("PopoverGroup", [
    [
      STATES.rest,
      () => (
        <PopoverGroup label={FIELDS.city} note={SAID.gst}>
          {FIELDS.cities.slice(0, 2).map((each, at) => (
            <ToggleButton key={each} pressed={at === 0} onClick={nothing}>
              {each}
            </ToggleButton>
          ))}
        </PopoverGroup>
      ),
    ],
  ]),
  ...shown("PopoverHeading", [[STATES.rest, () => <PopoverHeading>{FIELDS.city}</PopoverHeading>]]),
  ...shown("PopoverNote", [[STATES.rest, () => <PopoverNote>{PEOPLE.area}</PopoverNote>]]),
  ...shown("PopoverItem", [
    ...touched(() => <PopoverItem onClick={nothing}>{ACTS.book}</PopoverItem>),
    [
      "Danger",
      () => (
        <PopoverItem tone="danger" onClick={nothing}>
          {ACTS.remove}
        </PopoverItem>
      ),
    ],
  ]),
  ...shown(
    "PopoverLink",
    touched(() => <PopoverLink href="#library">{ACTS.signOut}</PopoverLink>),
  ),
  ...shown("SearchMenu", [
    [
      STATES.rest,
      () => (
        <div className={styles.searched}>
          <Kept start="">
            {(text, keep) => (
              <SearchMenu label={FIELDS.find} value={text} onChange={keep} groups={[]} none={SAID.none} keyHint="/" />
            )}
          </Kept>
        </div>
      ),
    ],
  ]),
  opening("SearchMenu", STATES.open, "search", () =>
    searched(FIELDS.cities[0], [{ key: "clients", name: LISTS.client, results: people }]),
  ),
  opening("SearchMenu", STATES.empty, "search-empty", () => searched(PEOPLE.rohan, [])),
]);
