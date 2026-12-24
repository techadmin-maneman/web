// An item of the call library in the right drawer: its text first, then its name, role and file, each changed where it
// reads, and the files it has had. At its foot: say it is still right, replace its file, or retire it.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { Button, RowButton } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { EmptyState } from "@maneman/ui/EmptyState";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { ChoiceRow, ReadRow, TextRow } from "@maneman/ui/RecordRows";
import { PanelFailed, PanelLoading, PanelMissing } from "@maneman/ui/States";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { useLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { NAME_AT_MOST } from "@rules/policy/library.ts";
import { useCallback, useState } from "react";
import { library as copy } from "../content/library.ts";
import { Told } from "../flows/Told.tsx";
import { LinkedNames } from "../lib/LinkedNames.tsx";
import history from "../lib/word-history.module.css";
import { kindPath, SETTINGS_PAGE_NAMES, settingsPath, type SettingsTab } from "../route.ts";
import { rolesFor } from "./AddFile.tsx";
import { whoDid } from "./changing.ts";
import type { Others } from "./FileField.tsx";
import { FileText } from "./FileText.tsx";
import { libraryApi, type Item, type Listed } from "./library-api.ts";
import { ReplaceFile } from "./ReplaceFile.tsx";
import { useItemActs, type ItemActs } from "./useItemActs.ts";
import styles from "./library.module.css";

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
    <p className={classes(styles.checked, styles.line)}>
      {said()}
      {due && <Badge tone="attention">{copy.due}</Badge>}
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
      <h3 className={form.ruleTitle}>{copy.usedBy.title}</h3>
      <p className={styles.usedBy}>{said()}</p>
    </section>
  );
}

function Rows({ item, acts, seesPrices }: { item: Item; acts: ItemActs; seesPrices: boolean }) {
  if (item.own) return <ReadRow label={copy.changedOn} value={<ChangedOn />} />;
  const mayChange = item.mine && item.retired === null;
  const current = item.versions.find((version) => version.in_use);
  const file = current?.file ?? null;
  return (
    <>
      <TextRow
        label={copy.name}
        mayChange={mayChange}
        value={item.name}
        maxLength={NAME_AT_MOST}
        save={(typed) => acts.rename(typed)}
      />
      <ChoiceRow
        label={copy.role}
        mayChange={mayChange}
        value={item.role}
        shown={copy.roles[item.role]}
        choices={rolesFor(seesPrices).map((role) => [role, copy.roles[role]] as const)}
        save={(chosen) => {
          const role = rolesFor(seesPrices).find((each) => each === chosen);
          return role === undefined ? Promise.resolve(null) : acts.giveRole(role);
        }}
      />
      {current !== undefined && file !== null && (
        <ReadRow
          label={copy.file}
          value={
            <>
              {file.name}
              {file.kept && (
                <RowButton
                  beside
                  icon={ACTION_ICONS.download}
                  aria-label={copy.downloadLabel(file.name)}
                  busy={acts.busy}
                  onClick={() => void acts.download(current.version, file.name)}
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
function History({ item, onBack }: { item: Item; onBack: ((version: number) => void) | null }) {
  return (
    <section className={form.group}>
      <h3 className={form.ruleTitle}>{copy.history.title}</h3>
      <ol className={history.versions}>
        {item.versions.map(({ version, set, file }, at) => {
          const by = copy.history.by(byWhom(set.by), set.at, today());
          return (
            <li key={version} className={history.version}>
              <span className={classes(history.when, styles.by)}>{by}</span>
              <span className={history.said}>{file?.name}</span>
              {at === 1 && onBack !== null && (
                <RowButton
                  beside
                  icon={ACTION_ICONS.check}
                  aria-label={copy.history.useLabel(by)}
                  onClick={() => {
                    onBack(version);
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
type Asked = { readonly what: "retire" } | { readonly what: "back"; readonly version: number };

function Question({ asked, item, acts, onAnswer }: { asked: Asked; item: Item; acts: ItemActs; onAnswer: () => void }) {
  const [title, body, yes, no, act] =
    asked.what === "retire"
      ? ([copy.retire.asks(item.name), copy.retire.body, copy.retire.button, copy.retire.no, acts.retire] as const)
      : ([
          ...([copy.history.asks, copy.history.body, copy.history.yes, copy.history.no] as const),
          () => acts.goBack(asked.version),
        ] as const);
  return (
    <ConfirmSheet
      title={title}
      body={body}
      yes={yes}
      no={no}
      onYes={() => {
        onAnswer();
        void act();
      }}
      onNo={onAnswer}
    />
  );
}

function Foot({ item, acts, onReplace, onRetire }: Record<"onReplace" | "onRetire", () => void> & OpenItem) {
  if (item.retired !== null) {
    return (
      <Button variant="outline" size="small" busy={acts.busy} onClick={() => void acts.restore()}>
        {copy.restore.button}
      </Button>
    );
  }
  return (
    <>
      <Button
        variant={item.due ? "primary" : "outline"}
        size="small"
        busy={acts.busy}
        onClick={() => void acts.check()}
      >
        {copy.stillRight.button}
      </Button>
      <Button variant="outline" size="small" disabled={acts.busy} onClick={onReplace}>
        {copy.replace.button}
      </Button>
      <Button variant="outline" size="small" disabled={acts.busy} onClick={onRetire}>
        {copy.retire.button}
      </Button>
      {acts.came?.why === "used" && (
        <InlineMessage tone="error">
          <LinkedNames items={item.used_by} to={kindPath} />
          {copy.retire.used(item.used_by.length)}
        </InlineMessage>
      )}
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
          onDone(copy.replace.done);
        }}
        onClose={() => {
          setReplacing(false);
        }}
      />
    );
  }
  const none = item.hidden ? copy.hidden : copy.notMade;
  return (
    <>
      <FormDrawer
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
                if (item.used_by.length > 0) acts.sayUsed();
                else setAsked({ what: "retire" });
              }}
            />
          ) : undefined
        }
      >
        {acts.came !== null && acts.came.why === undefined && <Told {...acts.came} />}
        <Standing item={item} />
        {item.text === null ? (
          <EmptyState look="line" line={none} />
        ) : (
          <FileText key={item.versions[0]?.version} text={item.text} look="boxed" />
        )}
        <UsedBy item={item} />
        <div className={classes(form.group, form.record, item.retired === null ? styles.rowsUnder : styles.rows)}>
          <Rows item={item} acts={acts} seesPrices={props.seesPrices} />
        </div>
        {!item.own && !item.hidden && (
          <History
            item={item}
            onBack={
              item.mine && item.retired === null
                ? (version) => {
                    setAsked({ what: "back", version });
                  }
                : null
            }
          />
        )}
      </FormDrawer>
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
    <FormDrawer title={listed.name} sub={copy.roles[listed.role]} onClose={props.onClose}>
      {failed()}
    </FormDrawer>
  );
}
