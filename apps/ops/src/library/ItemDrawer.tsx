// An item of the call library in the right drawer: its text first, then its name, role and file, each changed where it
// reads, and the files it has had. At its foot: say it is still right, replace its file, or retire it.

import { VERBS } from "@maneman/brand/action-icons";
import { typeLook } from "@maneman/ui/type";
import { Badge } from "@maneman/ui/Badge";
import { Button, RowButton } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { HANDED_ON } from "@maneman/ui/EditableRow";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Drawer } from "@maneman/ui/Drawer";
import { Fact } from "@maneman/ui/DescriptionList";
import { ValueRow } from "@maneman/ui/ValueRow";
import { PanelFailed, PanelLoading, PanelMissing } from "@maneman/ui/States";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { useLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { isForEveryKind, NAME_AT_MOST } from "@rules/policy/library.ts";
import { useCallback, useState } from "react";
import { library as copy } from "../content/library.ts";
import { Told } from "../lib/Told.tsx";
import { LinkedNames } from "../lib/LinkedNames.tsx";
import history from "../lib/word-history.module.css";
import { kindPath, SETTINGS_PAGE_NAMES, settingsPath, type SettingsTab } from "../route.ts";
import { rolesFor } from "./AddFile.tsx";
import { whoDid } from "./changing.ts";
import type { Others } from "./FileField.tsx";
import { FileText } from "./FileText.tsx";
import { libraryApi, type Item, type Listed, type Role } from "./library-api.ts";
import { ReplaceFile } from "./ReplaceFile.tsx";
import { useItemActs, type ItemActs } from "./useItemActs.ts";
import styles from "./library.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

/** Where what our own item says is changed: the site's words, the areas, and the rules it reads. */
const CHANGED_ON: readonly SettingsTab[] = ["words", "areas", "moves", "services", "referrals"];

const byWhom = (by: string | null): string => (by === null ? copy.itself : whoDid(by));
const today = (): string => todayInIndia(apiNow());

/** When it was last checked, made or retired, over its text. */
function Standing({ item: { own, checked, retired, due, versions } }: { item: Item }) {
  const [newest] = versions;
  if (own && newest === undefined) return null;
  const said = () => {
    if (own && newest !== undefined) return copy.made(newest.set.at, today());
    if (retired !== null) return copy.retiredOn(retired.at, today(), whoDid(retired.by));
    return copy.checked(checked.at, today(), byWhom(checked.by));
  };
  return (
    <p className={typeLook("secondary", styles.checked)}>
      {keptWhole(said())}
      {due && <Badge tone={STATE_TONES.words.waiting}>{copy.due}</Badge>}
    </p>
  );
}

const ChangedOn = () => (
  <LinkedNames items={CHANGED_ON.map((tab) => ({ id: tab, name: SETTINGS_PAGE_NAMES[tab] }))} to={settingsPath} />
);

/** The kinds of call that use it, each a link to its page; nothing of one retired, which none uses. */
function UsedBy({ item: { own, used_by: kinds, retired } }: { item: Item }) {
  if (retired !== null && kinds.length === 0) return null;
  const said = () => {
    if (own) return copy.uses.every;
    return kinds.length === 0 ? copy.usedBy.none : <LinkedNames items={kinds} to={kindPath} />;
  };
  return (
    <section className={form.group}>
      <h3 className={typeLook("card", form.ruleTitle)}>{copy.usedBy.title}</h3>
      <p className={styles.usedBy}>{said()}</p>
    </section>
  );
}

function Rows(props: {
  readonly item: Item;
  readonly acts: ItemActs;
  readonly seesPrices: boolean;
  readonly onAsk: (asked: Asked) => void;
}) {
  const { item, acts, seesPrices } = props;
  if (item.own) return <Fact term={copy.changedOn} details={<ChangedOn />} />;
  const mayChange = item.mine && item.retired === null;
  const current = item.versions.find((version) => version.in_use);
  const file = current?.file ?? null;
  return (
    <>
      <ValueRow
        kind="words"
        label={copy.name}
        mayChange={mayChange}
        value={item.name}
        maxLength={NAME_AT_MOST}
        save={(typed) => acts.rename(typed)}
        undo={false}
      />
      <ValueRow
        kind="choice"
        label={copy.role}
        mayChange={mayChange}
        value={item.role}
        shown={copy.roles[item.role]}
        choices={rolesFor(seesPrices).map((role) => [role, copy.roles[role]] as const)}
        save={(chosen) => {
          const role = rolesFor(seesPrices).find((each) => each === chosen);
          if (role === undefined) return Promise.resolve(null);
          if (item.role !== "prices" || role === "prices") return acts.giveRole(role);
          props.onAsk({ what: "open", role });
          return Promise.resolve(HANDED_ON);
        }}
        undo={false}
      />
      {current !== undefined && file !== null && (
        <Fact
          term={copy.file}
          details={
            <>
              {file.name}
              {file.kept && (
                <RowButton
                  beside
                  icon={VERBS.download}
                  aria-label={copy.downloadLabel(file.name)}
                  {...acts.pressed("download", () => void acts.download(current.version, file.name))}
                >
                  {copy.download}
                </RowButton>
              )}
            </>
          }
        />
      )}
    </>
  );
}

/** The files it has had, newest first; the one before may be used again. */
function History({ item, onAsk }: { item: Item; onAsk: ((asked: Asked) => void) | null }) {
  return (
    <section className={form.group}>
      <h3 className={typeLook("card", form.ruleTitle)}>{copy.history.title}</h3>
      <ol className={history.versions}>
        {item.versions.map(({ version, set, file }, at) => {
          const by = copy.history.by(byWhom(set.by), set.at, today());
          return (
            <li key={version} className={history.version}>
              <span className={typeLook("secondary", classes(history.when, styles.by))}>{keptWhole(by)}</span>
              <span className={history.said}>{file?.name ?? copy.hidden}</span>
              {at === 1 && file !== null && onAsk !== null && (
                <RowButton
                  beside
                  icon={VERBS.restore}
                  aria-label={copy.history.useLabel(by)}
                  onClick={() => {
                    onAsk({ what: "back", version });
                  }}
                >
                  {copy.history.use}
                </RowButton>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** What is asked before it is done. */
type Asked =
  | { readonly what: "retire" }
  | { readonly what: "back"; readonly version: number }
  /** Out of Prices, to this role. */
  | { readonly what: "open"; readonly role: Role };

function Question({ asked, item, acts, onAnswer }: { asked: Asked; item: Item; acts: ItemActs; onAnswer: () => void }) {
  /** Sent, and the question gone once nothing refused it. */
  const answers = (send: () => Promise<string | null>) => ({
    onYes: async () => {
      const refused = await send();
      if (refused === null) onAnswer();
      return refused;
    },
    onNo: onAnswer,
  });
  switch (asked.what) {
    case "retire": {
      const { asks, body, button: yes, no } = copy.retire;
      return (
        <ConfirmSheet act="library.retire" title={asks(item.name)} {...{ body, yes, no }} {...answers(acts.retire)} />
      );
    }
    case "back": {
      const { asks: title, body, opens, yes, no } = copy.history;
      const wasPrices = item.versions.find(({ version }) => version === asked.version)?.role === "prices";
      const said = wasPrices && item.role !== "prices" ? opens : body;
      return (
        <ConfirmSheet
          act="library.go-back"
          body={said(item.used_by.length > 0)}
          {...{ title, yes, no }}
          {...answers(() => acts.goBack(asked.version))}
        />
      );
    }
    case "open": {
      const { asks: title, body, yes, no } = copy.openUp;
      return (
        <ConfirmSheet
          act="library.out-of-prices"
          {...{ title, body, yes, no }}
          {...answers(() => acts.giveRole(asked.role))}
        />
      );
    }
  }
}

function Foot({ item, acts, onReplace, onRetire }: Record<"onReplace" | "onRetire", () => void> & OpenItem) {
  if (item.retired !== null) {
    return (
      <Button
        icon={VERBS.restore}
        variant="secondary"
        size="small"
        {...acts.pressed("restore", () => void acts.restore())}
      >
        {copy.restore.button}
      </Button>
    );
  }
  return (
    <>
      <Button
        variant={item.due ? "primary" : "secondary"}
        words
        size="small"
        {...acts.pressed("check", () => void acts.check())}
      >
        {copy.stillRight.button}
      </Button>
      <Button variant="secondary" words size="small" settling={acts.busy} onClick={onReplace}>
        {copy.replace.button}
      </Button>
      <Button icon={VERBS.retire} variant="secondary" size="small" settling={acts.busy} onClick={onRetire}>
        {copy.retire.button}
      </Button>
    </>
  );
}
interface OpenItem {
  readonly item: Item;
  readonly acts: ItemActs;
}

interface Opened {
  readonly others: Others;
  readonly seesPrices: boolean;
  /** Closes it, with what to say on the page. */
  readonly onDone: (words: string) => void;
  readonly onClose: () => void;
}

function OpenedItem(props: Opened & { readonly item: Item; readonly onItem: (item: Item) => void }) {
  const { item, onItem, onDone, onClose } = props;
  const acts = useItemActs({ item, onItem, onDone });
  const [isReplacing, setReplacing] = useState(false);
  const [asked, setAsked] = useState<Asked | null>(null);
  if (isReplacing) {
    return (
      <ReplaceFile
        item={item}
        others={props.others}
        onItem={onItem}
        onDone={() => {
          onDone(copy.replace.done(item.used_by.length > 0));
        }}
        onClose={() => {
          setReplacing(false);
        }}
      />
    );
  }
  return (
    <>
      <Drawer
        title={item.name}
        sub={copy.roles[item.role]}
        busy={acts.busy}
        onClose={onClose}
        foot={
          item.mine ? (
            <Foot
              item={item}
              acts={acts}
              onReplace={() => {
                setReplacing(true);
              }}
              onRetire={() => {
                if (!isForEveryKind(item) && item.used_by.length > 0) acts.sayUsed();
                else setAsked({ what: "retire" });
              }}
            />
          ) : undefined
        }
      >
        {acts.came !== null && acts.came.why === undefined && <Told {...acts.came} />}
        <Standing item={item} />
        {item.text === null ? (
          <EmptyState look="line" line={item.hidden ? copy.hidden : copy.notMade} />
        ) : (
          <FileText key={item.versions[0]?.version} text={item.text} look="boxed" />
        )}
        <UsedBy item={item} />
        <div className={classes(form.group, form.record, item.retired === null ? styles.rowsUnder : styles.rows)}>
          <Rows item={item} acts={acts} seesPrices={props.seesPrices} onAsk={setAsked} />
        </div>
        {!item.own && !item.hidden && (
          <History item={item} onAsk={item.mine && item.retired === null ? setAsked : null} />
        )}
        {acts.came?.why === "used" && (
          <Told
            tone="bad"
            names={<LinkedNames items={item.used_by} to={kindPath} />}
            words={copy.retire.used(item.used_by.length)}
          />
        )}
      </Drawer>
      {asked !== null && (
        <Question
          asked={asked}
          item={item}
          acts={acts}
          onAnswer={() => {
            setAsked(null);
          }}
        />
      )}
    </>
  );
}

export function ItemDrawer({ listed, ...props }: Opened & { readonly listed: Listed }) {
  const { id } = listed;
  const [loaded, retry, answered] = useLoad(
    useCallback(() => libraryApi.item(id), [id]),
    `library item ${id}`,
  );
  if (loaded.state === "loaded") {
    return (
      <OpenedItem
        {...props}
        item={loaded.value.item}
        onItem={(item) => {
          answered({ item });
        }}
      />
    );
  }
  const failed = () => {
    if (loaded.state === "loading") return <PanelLoading />;
    if (loaded.notFound) return <PanelMissing line={copy.missing} />;
    return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  };
  return (
    <Drawer title={listed.name} sub={copy.roles[listed.role]} onClose={props.onClose}>
      {failed()}
    </Drawer>
  );
}
