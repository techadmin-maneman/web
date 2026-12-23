// The kit's console frame (./KitScreen.tsx): a page's head, the row that narrows a list, its figures and badges, a
// record's facts, Settings, the account's panel and the navigation open and folded. Each follows the theme.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { GLYPHS } from "@maneman/brand/icons";
import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { Breadcrumbs } from "@maneman/ui/Breadcrumbs";
import { Button, RowButton } from "@maneman/ui/Button";
import { Caps } from "@maneman/ui/Caps";
import { DescriptionList } from "@maneman/ui/DescriptionList";
import { Field, NumberInput, Select } from "@maneman/ui/Field";
import { Icon } from "@maneman/ui/Icon";
import { Columns, Stack } from "@maneman/ui/Layout";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { PageHeader } from "@maneman/ui/PageHeader";
import { Panel } from "@maneman/ui/Panel";
import { Popover, PopoverChoice, PopoverHeading, PopoverItem, PopoverLink, PopoverNote } from "@maneman/ui/Popover";
import { SearchInput } from "@maneman/ui/SearchInput";
import { SearchMenu } from "@maneman/ui/SearchMenu";
import { SettingRow, SettingValue } from "@maneman/ui/SettingRow";
import { ChangeBar, SettingsLayout, SubNav } from "@maneman/ui/SettingsLayout";
import { NavAccount, NavButton, NavGroup, NavItem, SideNav } from "@maneman/ui/SideNav";
import { StatTile } from "@maneman/ui/StatTile";
import { TabBar, TabBarItem } from "@maneman/ui/TabBar";
import { columnWidth, RowOpener, rowRule, type RuleTone, Table } from "@maneman/ui/Table";
import { TabButton, Tabs } from "@maneman/ui/Tabs";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { TimelineDays, TimelineKinds } from "@maneman/ui/TimelineDays";
import { Toolbar } from "@maneman/ui/Toolbar";
import { typeLook } from "@maneman/ui/type";
import { useState } from "react";
import { kit as words } from "../content/kit.ts";
import { OpeningKit } from "./OpeningKit.tsx";
import { Pairs } from "./Pairs.tsx";
import styles from "./kit.module.css";

const NAV_ICONS = [ACTION_ICONS.house, ACTION_ICONS.listChecks, ACTION_ICONS.squareKanban, ACTION_ICONS.user] as const;
const TONES: readonly BadgeTone[] = ["neutral", "done", "attention", "warning", "error"];
/** A badge's tone as its row's rule, where the row is pressing. */
const RULE_OF: Partial<Record<BadgeTone, RuleTone>> = { attention: "attention", warning: "warning", error: "error" };

function Head() {
  return (
    <PageHeader
      title={words.page}
      meta={words.meta}
      crumbs={
        <Breadcrumbs
          label={words.where}
          crumbs={[{ label: words.crumbs[0], to: "#kit" }, { label: words.crumbs[1] }]}
        />
      }
      actions={
        <>
          <Button icon={ACTION_ICONS.ellipsis} variant="outline" size="small">
            {words.more}
          </Button>
          <Button icon={ACTION_ICONS.plus} variant="primary" size="small">
            {words.action}
          </Button>
        </>
      }
      tabs={
        <Tabs label={words.tabs}>
          <TabButton current>{words.tab(1)}</TabButton>
          <TabButton current={false}>{words.tab(2)}</TabButton>
        </Tabs>
      }
    />
  );
}

function Figures() {
  return (
    <>
      <DescriptionList items={words.facts} />
      <Columns>
        {words.tiles.map((tile) => (
          <StatTile
            key={tile.label}
            label={tile.label}
            value={tile.value}
            tone={"tone" in tile ? tile.tone : "plain"}
            to="#kit"
          />
        ))}
      </Columns>
    </>
  );
}

function List() {
  const [find, setFind] = useState("");
  return (
    <>
      <Toolbar label={words.narrow} end={words.matching}>
        <SearchInput label={words.search} value={find} onChange={setFind} />
        <Field label={words.city} labelHidden>
          {(control) => (
            <Select {...control} pill width="choice">
              {words.cities.map((city) => (
                <option key={city}>{city}</option>
              ))}
            </Select>
          )}
        </Field>
      </Toolbar>
      <Panel
        titleId="kit-console-panel"
        title={words.panel}
        count={TONES.length}
        actions={
          <Popover label={words.more} button={<Icon d={GLYPHS.more} size="sm" weight="heavy" />}>
            {(close) => (
              <PopoverItem tone="danger" onClick={close}>
                {words.remove}
              </PopoverItem>
            )}
          </Popover>
        }
      >
        <Table>
          <thead>
            <tr>
              <th scope="col">{words.column}</th>
              <th scope="col" className={columnWidth("count")}>
                {words.figure}
              </th>
            </tr>
          </thead>
          <tbody>
            {TONES.map((tone, at) => (
              <tr key={tone} className={rowRule(RULE_OF[tone])}>
                <th scope="row">
                  <RowOpener onOpen={() => undefined} meta={words.rows[0].meta}>
                    {words.cell(at + 1)}
                  </RowOpener>
                </th>
                <td>
                  <Badge tone={tone}>{words.badges[tone]}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Panel>
      <ListRows label={words.panel}>
        {words.rows.map((row) => (
          <ListRow
            key={row.title}
            lead={row.lead}
            title={row.title}
            meta={row.meta}
            end={row.end}
            endTone={"tone" in row ? row.tone : "muted"}
            rule={"tone" in row ? row.tone : undefined}
            onClick={() => undefined}
            action={
              row === words.rows[0] ? <RowButton icon={ACTION_ICONS.clipboardCheck}>{words.act}</RowButton> : undefined
            }
          />
        ))}
      </ListRows>
    </>
  );
}

/** A picker: the city as a field, the places by kind, the chosen one ticked, a figure beside each; and a search. */
function Picker() {
  const [city, setCity] = useState<string>(words.cities[0]);
  const [text, setText] = useState("");
  const found = words.rows.filter((row) => text !== "" && row.title.toLowerCase().includes(text.toLowerCase()));
  return (
    <div className={styles.row}>
      <SearchMenu
        label={words.search}
        value={text}
        onChange={setText}
        none={words.none}
        keyHint="/"
        groups={[
          {
            key: "rows",
            name: words.panel,
            results: found.map((row) => ({
              key: row.title,
              label: row.title,
              detail: row.meta,
              onChoose: () => undefined,
            })),
          },
        ]}
      />
      <Popover
        className={styles.picker}
        look="field"
        icon={ACTION_ICONS.mapPin}
        align="start"
        label={words.picker(city)}
        button={city}
      >
        {(close) =>
          words.pickerGroups.map((group, at) => (
            <div key={group}>
              <PopoverHeading>{group}</PopoverHeading>
              {words.cities.map((each) => (
                <PopoverChoice
                  key={each}
                  chosen={each === city}
                  detail={words.pickerDetails[at]}
                  detailTone={at === 1 ? "warning" : "muted"}
                  onClick={() => {
                    setCity(each);
                    close();
                  }}
                >
                  {each}
                </PopoverChoice>
              ))}
            </div>
          ))
        }
      </Popover>
    </div>
  );
}

function Settings() {
  const [radius, setRadius] = useState("200");
  const groups = words.settingsGroups.map((group, first) => ({
    name: group.name,
    items: group.items.map((name, at) => ({ name, to: `#${name}`, current: first === 0 && at === 0 })),
  }));
  return (
    <SettingsLayout menu={<SubNav label={words.settingsMenu} groups={groups} />}>
      <Panel titleId="kit-settings" title={words.settingsGroups[0].items[0]}>
        <SettingRow label={words.radius} unit={words.metres}>
          {(control) => (
            <NumberInput
              {...control}
              width="figure"
              value={radius}
              onChange={(event) => {
                setRadius(event.currentTarget.value);
              }}
            />
          )}
        </SettingRow>
        <SettingRow label={words.wait} unit={words.minutes} error={words.error}>
          {(control) => <NumberInput {...control} width="figure" defaultValue={500} />}
        </SettingRow>
        <SettingValue label={words.radius} value={words.viewOnly} />
      </Panel>
      <ChangeBar count={words.changes}>
        <Button icon={ACTION_ICONS.x} variant="quiet" size="small">
          {words.discard}
        </Button>
        <Button icon={ACTION_ICONS.eye} variant="primary" size="small">
          {words.review}
        </Button>
      </ChangeBar>
    </SettingsLayout>
  );
}

function Navigation() {
  return (
    <>
      <div className={styles.row}>
        <Popover label={words.account} button={<span>PN</span>}>
          {(close) => (
            <>
              <PopoverNote>{words.signedIn}</PopoverNote>
              <PopoverItem onClick={close}>{words.toggle}</PopoverItem>
              <PopoverLink href="#kit">{words.signOut}</PopoverLink>
            </>
          )}
        </Popover>
      </div>
      <div className={styles.navs}>
        {[false, true].map((folded) => (
          <SideNav
            key={String(folded)}
            label={`${words.nav} ${String(folded)}`}
            folded={folded}
            head={<Caps>{words.nav}</Caps>}
            foot={
              <>
                <NavButton icon={ACTION_ICONS.panelLeft} name={words.fold} onClick={() => undefined} />
                <NavAccount label={words.account} initials="PN" name={words.person} detail={words.signedIn}>
                  {(close) => <PopoverItem onClick={close}>{words.toggle}</PopoverItem>}
                </NavAccount>
              </>
            }
          >
            {words.navGroups.map((group, half) => (
              <NavGroup key={group} label={group}>
                {words.navItems.slice(half * 2, half * 2 + 2).map((item, at) => (
                  <NavItem
                    key={item.name}
                    to="#kit"
                    icon={NAV_ICONS[half * 2 + at] ?? ACTION_ICONS.listChecks}
                    name={item.name}
                    current={half * 2 + at === 1}
                    count={item.count}
                    urgent={"urgent" in item}
                  />
                ))}
              </NavGroup>
            ))}
          </SideNav>
        ))}
      </div>
      <TabBar className={styles.tabBar} label={words.nav}>
        {words.navItems.map((item, at) => (
          <TabBarItem
            key={item.name}
            to="#kit"
            icon={NAV_ICONS[at] ?? ACTION_ICONS.listChecks}
            name={item.name}
            current={at === 1}
            count={item.count}
            urgent={"urgent" in item}
          />
        ))}
      </TabBar>
    </>
  );
}

/** A log newest first, narrowed to a kind by the row above it. */
function Log() {
  const [kind, setKind] = useState<(typeof words.logKinds)[number]["kind"]>("all");
  const [open, setOpen] = useState<{ readonly what: string; readonly text: string } | null>(null);
  const days = words.logDays
    .map(({ heading, lines }) => ({
      key: heading,
      heading,
      lines: lines
        .filter((line) => kind === "all" || line.kind === kind)
        .map((line) => ({
          key: line.time,
          icon: line.kind === "visit" ? ACTION_ICONS.calendar : ACTION_ICONS.stickyNote,
          what: line.what,
          ...("opens" in line
            ? {
                onOpen: () => {
                  setOpen(line);
                },
              }
            : { to: "#kit" }),
          by: line.by,
          time: line.time,
          tone: line.tone,
          ...("text" in line ? { text: line.text } : {}),
        })),
    }))
    .filter((day) => day.lines.length > 0);
  return (
    <Panel titleId="kit-log" title={words.log}>
      <TimelineKinds label={words.logShow} kinds={words.logKinds} chosen={kind} onChoose={setKind} />
      <TimelineDays days={days} />
      {open !== null && (
        <FormDrawer
          title={open.what}
          onClose={() => {
            setOpen(null);
          }}
        >
          <p>{open.text}</p>
        </FormDrawer>
      )}
    </Panel>
  );
}

export function ConsoleKit() {
  return (
    <section className={styles.section} aria-label={words.console}>
      <h2 className={typeLook("title-3", styles.sectionTitle)}>{words.console}</h2>
      <Stack gap="24">
        <Head />
        <Figures />
        <List />
        <OpeningKit />
        <Log />
        <Pairs />
        <Picker />
        <Settings />
        <Navigation />
      </Stack>
    </section>
  );
}
