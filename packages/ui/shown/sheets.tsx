// The library page's sheets, drawers and menus (./LibraryPage.tsx). Each opens by its own name in the address, `?open=`.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { useEffect, useRef } from "react";
import { ActionBar } from "../ActionBar.tsx";
import { Button } from "../Button.tsx";
import { CancelButton } from "../CancelButton.tsx";
import { ConfirmSheet, type QuestionProps } from "../ConfirmSheet.tsx";
import { QuestionPlace } from "../question-place.ts";
import { DescriptionList } from "../DescriptionList.tsx";
import { Dialog } from "../Dialog.tsx";
import { Drawer } from "../Drawer.tsx";
import { DrawerButton } from "../DrawerButton.tsx";
import { DrawerStep } from "../DrawerStep.tsx";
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
import { PickList } from "../PickList.tsx";
import { QuestionDrawer } from "../QuestionDrawer.tsx";
import { SearchMenu } from "../SearchMenu.tsx";
import { Segmented } from "../Segmented.tsx";
import { Sheet, SheetPanel } from "../Sheet.tsx";
import { typeLook } from "../type.ts";
import { adding } from "./facts.tsx";
import { FACTS, LISTS } from "./page-words.ts";
import { paymentsTable, WithView } from "./tables.tsx";
import styles from "./library-page.module.css";
import {
  Kept,
  named,
  nothing,
  onCards,
  opening,
  over,
  pressed,
  PressedOpen,
  reached,
  shown,
  touched,
  TypedIn,
  type Sample,
} from "./sample.tsx";
import { ACTS, DAYS, FIELDS, LONG_LINE, PEOPLE, SAID, STATES } from "./words.ts";

const people = [
  { key: "rohan", label: PEOPLE.rohan, detail: PEOPLE.area, onChoose: nothing },
  { key: "karan", label: PEOPLE.karan, detail: PEOPLE.otherArea, onChoose: nothing },
];

const TWO_CITIES = FIELDS.cities.slice(0, 2).map((each) => [each, each] as const);

/** A search as the console's head holds it: a box of its own width, its results no wider. */
const searched = (
  typed: string,
  groups: Parameters<typeof SearchMenu>[0]["groups"],
  state?: NonNullable<Parameters<typeof SearchMenu>[0]["state"]>,
) => (
  <div className={styles.searched}>
    <SearchMenu
      open
      label={FIELDS.find}
      value={typed}
      onChange={nothing}
      groups={groups}
      none={SAID.none}
      state={state ?? "settled"}
    />
  </div>
);

const clientsFound = [{ key: "clients", name: LISTS.client, results: people }];

/** Someone to choose, of a few read at a glance or of more than that. */
const pick = (names: readonly string[], typed?: string) => {
  const list = (close: () => void) => (
    <PickList
      label={ACTS.assign}
      items={names.map((name, at) => ({
        key: name,
        label: name,
        person: name,
        ...(at < 2 ? { detail: at === 0 ? PEOPLE.area : PEOPLE.otherArea } : {}),
      }))}
      onChoose={nothing}
      onClose={close}
    />
  );
  return (close: () => void) => (typed === undefined ? list(close) : <TypedIn words={typed}>{list(close)}</TypedIn>);
};

const pickButton = (names: readonly string[], typed?: string) => (
  <Popover look="field" align="start" label={ACTS.assign} button={ACTS.assign}>
    {pick(names, typed)}
  </Popover>
);

const pickMenu = (names: readonly string[], typed?: string) => <PressedOpen>{pickButton(names, typed)}</PressedOpen>;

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
    <CancelButton onClick={nothing} />
    <Button variant="primary">{ACTS.save}</Button>
  </>
);

/** A drawer with a title, its facts and a foot, or as a sample changes it. */
const drawer = (props: Partial<Parameters<typeof Drawer>[0]> = {}) => (
  <Drawer title={DAYS.service} sub={PEOPLE.rohan} onClose={nothing} foot={saveOrCancel} {...props}>
    {props.children ?? <DescriptionList items={FACTS.items} />}
  </Drawer>
);

const stepIn = (title: string) =>
  drawer({
    children: (
      <DrawerStep title={title} onBack={nothing}>
        {adding(false)}
      </DrawerStep>
    ),
  });

const longBody = Array.from({ length: 24 }, (_, at) => <p key={at}>{LONG_LINE}</p>);

/** The same with the keyboard on the body that holds them, as Tab brings it there. */
function LongBodyReached() {
  const first = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    first.current?.parentElement?.focus();
  }, []);
  return (
    <>
      <span ref={first} hidden />
      {longBody}
    </>
  );
}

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

/** The question before a refund, or as a sample changes it. */
const question = (props: Partial<QuestionProps>) => (
  <ConfirmSheet title={SAID.refund} yes={ACTS.yes} onYes={nothing} onNo={nothing} {...props} />
);

/** What a menu's panel holds. */
const IN_MENUS = ["PickList", "PopoverGroup", "PopoverHeading", "PopoverNote", "PopoverItem", "PopoverLink"];

export const sheets: readonly Sample[] = onCards(IN_MENUS, [
  opening("Sheet", STATES.open, "sheet", () => sheet({})),
  opening("Sheet", "A step in", "sheet-step", () => sheet({ onBack: nothing })),
  opening("Sheet", "Held", "sheet-held", () => sheet({ held: true })),
  opening("Sheet", "Long title", "sheet-title", () => sheet({ title: LONG_LINE })),
  opening("Sheet", "Long body", "sheet-body", () =>
    sheet({
      children: longBody,
    }),
  ),
  opening("Sheet", `Long body, ${STATES.focus.toLowerCase()}`, "sheet-body-focus", () =>
    sheet({ children: <LongBodyReached /> }),
  ),
  opening("Sheet", "No foot", "sheet-no-foot", () => sheet({ foot: undefined })),
  opening("Sheet", "Whole screen", "sheet-whole", () => sheet({ whole: true })),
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
  opening("ConfirmSheet", STATES.open, "question", () => question({ body: SAID.refundBody })),
  opening("ConfirmSheet", "For good", "question-danger", () => question({ body: SAID.refundBody, tone: "danger" })),
  opening("ConfirmSheet", "A change", "question-change", () => question({ change: [SAID.moved] })),
  opening("ConfirmSheet", "A word to type", "question-typed", () => question({ typed: ACTS.yes })),
  opening("ConfirmSheet", STATES.busy, "question-busy", () => question({ body: SAID.refundBody, busy: true })),
  opening("ConfirmSheet", STATES.wrong, "question-refused", () =>
    question({ body: SAID.refundBody, refused: SAID.refundRefused }),
  ),
  opening("ConfirmSheet", "Long words", "question-long", () => question({ title: LONG_LINE, yes: LONG_LINE })),
  opening("QuestionDrawer", "None open", "question-drawer", () => (
    <QuestionPlace value={QuestionDrawer}>{question({ body: SAID.refundBody })}</QuestionPlace>
  )),
  opening("QuestionDrawer", "In an open drawer", "question-in-drawer", () => (
    <QuestionPlace value={QuestionDrawer}>
      {drawer({ children: question({ body: SAID.refundBody, tone: "danger" }) })}
    </QuestionPlace>
  )),
  opening("Dialog", STATES.open, "dialog", () => (
    <Dialog labelledBy="library-dialog" className={styles.dialog ?? ""} canClose onDismiss={nothing}>
      <h2 className={typeLook("card")} id="library-dialog">
        {SAID.refund}
      </h2>
      <p>{SAID.refundBody}</p>
      <div className={styles.row}>
        <CancelButton onClick={nothing} />
        <Button variant="destructive">{ACTS.yes}</Button>
      </div>
    </Dialog>
  )),
  opening("Drawer", STATES.open, "drawer", () => drawer()),
  opening("Drawer", "Wide", "drawer-wide", () =>
    drawer({ wide: true, children: <WithView>{paymentsTable}</WithView> }),
  ),
  opening("Drawer", "A step in", "drawer-step", () => drawer({ onBack: nothing })),
  opening("Drawer", "Held", "drawer-held", () => drawer({ busy: true })),
  opening("Drawer", "Long title", "drawer-title", () => drawer({ title: LONG_LINE })),
  opening("Drawer", "Long body", "drawer-body", () => drawer({ children: longBody })),
  opening("Drawer", `Long body, ${STATES.focus.toLowerCase()}`, "drawer-body-focus", () =>
    drawer({ children: <LongBodyReached /> }),
  ),
  opening("Drawer", "Tall", "drawer-tall", () => drawer({ tall: true, foot: undefined })),
  opening("ActionBar", "At a drawer’s foot", "drawer-bar", () =>
    drawer({
      foot: undefined,
      children: (
        <form>
          <DescriptionList items={FACTS.items} />
          <ActionBar
            cancel={<CancelButton onClick={nothing} />}
            second={
              <Button words variant="secondary">
                {ACTS.remove}
              </Button>
            }
          >
            <Button type="submit" variant="primary">
              {ACTS.save}
            </Button>
          </ActionBar>
        </form>
      ),
    }),
  ),
  opening("DrawerStep", STATES.open, "step", () => stepIn(FACTS.service)),
  opening("DrawerStep", "Long title", "step-title", () => stepIn(LONG_LINE)),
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
        <DrawerButton variant="primary" label={FACTS.service}>
          {() => <p>{LONG_LINE}</p>}
        </DrawerButton>
      ),
    ],
    [
      STATES.off,
      () => (
        <DrawerButton variant="primary" label={FACTS.service} waitsFor={SAID.waits}>
          {() => <p>{LONG_LINE}</p>}
        </DrawerButton>
      ),
    ],
  ]),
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
          <Segmented pressed label={FIELDS.city} options={TWO_CITIES} value={FIELDS.cities[0]} onChange={nothing} />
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
    // The pointer marks the row it is over, as the first is marked here: it has no look of its own.
    pressed(() => searched(FIELDS.cities[0], clientsFound), 2),
  ]),
  opening("SearchMenu", STATES.open, "search", () => searched(FIELDS.cities[0], clientsFound)),
  opening("SearchMenu", STATES.empty, "search-empty", () => searched(PEOPLE.rohan, [])),
  opening("SearchMenu", "Still asking", "search-finding", () => searched(PEOPLE.rohan, [], "finding")),
  opening("SearchMenu", "Not answered", "search-failed", () => searched(PEOPLE.rohan, [], "failed")),
  ...shown("PickList", [
    [STATES.rest, () => pick(PEOPLE.many.slice(0, 3))(nothing)],
    pressed(() => pick(PEOPLE.many.slice(0, 3))(nothing), 1),
    reached(() => pick(PEOPLE.many.slice(0, 3))(nothing)),
    ["Closed", () => pickButton(PEOPLE.many)],
  ]),
  opening("PickList", STATES.open, "pick", () => pickMenu(PEOPLE.many.slice(0, 3))),
  opening("PickList", "Over ten", "pick-long", () => pickMenu(PEOPLE.many)),
  opening("PickList", "Typed in", "pick-typed", () => pickMenu(PEOPLE.many, PEOPLE.typed)),
  opening("PickList", STATES.empty, "pick-none", () => pickMenu(PEOPLE.many, PEOPLE.nobody)),
]);
