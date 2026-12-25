// The library page's sheets, drawers and menus (./LibraryPage.tsx). Each opens by its own name in the address, `?open=`.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "../Button.tsx";
import { ConfirmSheet } from "../ConfirmSheet.tsx";
import { DescriptionList } from "../DescriptionList.tsx";
import { Dialog } from "../Dialog.tsx";
import { Drawer } from "../Drawer.tsx";
import { DrawerButton } from "../DrawerButton.tsx";
import { FormActions } from "../FormActions.tsx";
import { FormDrawer } from "../FormDrawer.tsx";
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
import { Sheet, SheetPanel } from "../Sheet.tsx";
import { ToggleButton } from "../ToggleButton.tsx";
import { typeLook } from "../type.ts";
import { FACTS, LISTS } from "./page-words.ts";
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
const searched = (groups: Parameters<typeof SearchMenu>[0]["groups"]) => (
  <div className={styles.searched}>
    <SearchMenu open label={FIELDS.find} value={PEOPLE.rohan} onChange={nothing} groups={groups} none={SAID.none} />
  </div>
);

const cityMenu = (look: "field" | "box") => (
  <Kept<string> start={FIELDS.cities[0]}>
    {(city, keep) => (
      <Popover look={look} align="start" icon={ACTION_ICONS.mapPin} label={FIELDS.city} button={city}>
        {(close) => (
          <>
            {FIELDS.cities.map((each, at) => (
              <PopoverChoice
                key={each}
                chosen={each === city}
                detail={LISTS.pieces[0].count + at}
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

const actsMenu = (
  <Popover label={ACTS.more} button={ACTS.more} look="box" align="start">
    {(close) => (
      <>
        <PopoverHeading>{PEOPLE.rohan}</PopoverHeading>
        <PopoverNote>{PEOPLE.area}</PopoverNote>
        <PopoverItem onClick={close}>{ACTS.book}</PopoverItem>
        <PopoverLink href="#library">{ACTS.all}</PopoverLink>
        <PopoverItem tone="danger" onClick={close}>
          {ACTS.remove}
        </PopoverItem>
      </>
    )}
  </Popover>
);

const drawer = (wide: boolean) => (
  <Drawer
    title={DAYS.service}
    sub={PEOPLE.rohan}
    wide={wide}
    onClose={nothing}
    foot={
      <>
        <Button variant="secondary" size="control">
          {ACTS.cancel}
        </Button>
        <Button variant="primary" size="control">
          {ACTS.save}
        </Button>
      </>
    }
  >
    <DescriptionList layout="ends" items={FACTS.items} />
  </Drawer>
);

/** A sheet with a title, a line and a foot, or as a sample changes it. */
const sheet = (props: Partial<Omit<Parameters<typeof Sheet>[0], "labelledBy" | "ref">>) => (
  <Sheet
    title={DAYS.service}
    closeLabel={ACTS.close}
    foot={
      <Button variant="primary" size="action">
        {ACTS.next}
      </Button>
    }
    onClose={nothing}
    {...props}
  >
    {props.children ?? <p>{LONG_LINE}</p>}
  </Sheet>
);

/** What a menu's panel holds. */
const IN_MENUS = ["PopoverGroup", "PopoverHeading", "PopoverNote", "PopoverItem", "PopoverLink"];

export const sheets: readonly Sample[] = onCards(IN_MENUS, [
  opening("Sheet", STATES.open, "sheet", () => sheet({})),
  opening("Sheet", "A step in", "sheet-step", () => sheet({ onBack: nothing })),
  opening("Sheet", "Held", "sheet-held", () => sheet({ held: true })),
  opening("Sheet", "Long title", "sheet-title", () => sheet({ title: LONG_LINE })),
  opening("Sheet", "Long body", "sheet-body", () =>
    sheet({
      children: Array.from({ length: 24 }, (_, at) => <p key={at}>{LONG_LINE}</p>),
    }),
  ),
  opening("Sheet", "No foot", "sheet-no-foot", () => sheet({ foot: undefined })),
  ...shown("SheetPanel", [[STATES.rest, () => <SheetPanel>{LONG_LINE}</SheetPanel>]]),
  opening("SheetPanel", "Its own head", "sheet-panel", () => (
    <Sheet labelledBy="library-sheet" onClose={nothing}>
      <SheetPanel>
        <h2 className={typeLook("section")} id="library-sheet">
          {DAYS.service}
        </h2>
        <p>{LONG_LINE}</p>
      </SheetPanel>
    </Sheet>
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
        <Button variant="primary" size="control">
          {ACTS.add}
        </Button>
      }
    >
      <p>{LONG_LINE}</p>
    </FormDrawer>
  )),
  ...shown("DrawerButton", [
    ...touched(() => <DrawerButton label={FACTS.service}>{() => <p>{LONG_LINE}</p>}</DrawerButton>),
    [
      "The page’s main one",
      () => (
        <DrawerButton variant="primary" label={FACTS.service}>
          {() => <p>{LONG_LINE}</p>}
        </DrawerButton>
      ),
    ],
    [
      STATES.off,
      () => (
        <DrawerButton label={FACTS.service} waitsFor={SAID.waits}>
          {() => <p>{LONG_LINE}</p>}
        </DrawerButton>
      ),
    ],
  ]),
  ...shown(
    "FormActions",
    [
      [
        STATES.rest,
        () => (
          <FormActions>
            <Button variant="secondary" size="control">
              {ACTS.cancel}
            </Button>
            <Button variant="primary" size="control">
              {ACTS.save}
            </Button>
          </FormActions>
        ),
      ],
    ],
    ["card"],
  ),
  ...shown("Popover", [
    ...touched(() => actsMenu),
    ["As a field", () => cityMenu("field")],
    ["As a box", () => cityMenu("box")],
    ...named("As a field", [over(() => cityMenu("field"))]),
    ...named("As a box", [over(() => cityMenu("box"))]),
    [
      STATES.count,
      () => (
        <Popover label={ACTS.more} button={ACTS.more} look="box" count={3}>
          {() => <PopoverNote>{PEOPLE.area}</PopoverNote>}
        </Popover>
      ),
    ],
  ]),
  opening("Popover", STATES.open, "menu", () => <PressedOpen>{actsMenu}</PressedOpen>),
  opening("PopoverChoice", STATES.open, "menu-choices", () => <PressedOpen>{cityMenu("field")}</PressedOpen>),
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
    touched(() => <PopoverLink href="#library">{ACTS.all}</PopoverLink>),
  ),
  ...shown("SearchMenu", [
    [
      STATES.rest,
      () => (
        <div className={styles.searched}>
          <Kept start="">
            {(text, keep) => (
              <SearchMenu
                label={FIELDS.find}
                value={text}
                onChange={keep}
                groups={[]}
                none={SAID.none}
                keyHint="/"
                open={false}
              />
            )}
          </Kept>
        </div>
      ),
    ],
  ]),
  opening("SearchMenu", STATES.open, "search", () =>
    searched([{ key: "clients", name: LISTS.client, results: people }]),
  ),
  opening("SearchMenu", STATES.empty, "search-empty", () => searched([])),
]);
