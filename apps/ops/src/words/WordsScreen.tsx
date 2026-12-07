// Growth · Words (docs/decisions/0126-the-words-page.md): every line of the site and every WhatsApp message to a
// client, found by page or by what it says. A row opens the line's record beside the table, where its wording changes
// where it reads, with its history beneath it (docs/decisions/0212-editing-in-place.md).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { PageActions } from "../frame/PageHead.tsx";
import { Toast } from "@maneman/ui/Toast";
import { whoWords } from "../lib/who.ts";
import { Button } from "@maneman/ui/Button";
import { Panel } from "@maneman/ui/Panel";
import { Table, TableScroll } from "@maneman/ui/Table";
import { TextButton } from "@maneman/ui/TextLink";
import { useLoad } from "@maneman/ui/useLoad";
import { indiaDate, shortDate } from "@maneman/web-kit/dates";
import { useState } from "react";
import { type Word } from "../api.ts";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { words as copy } from "../content/words.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { placeOf, WordRecord } from "./WordForm.tsx";
import { LastPublished, PublishCheck } from "./WordsPublish.tsx";
import form from "@maneman/ui/forms.module.css";
import styles from "./words-screen.module.css";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Badge } from "@maneman/ui/Badge";
import { wordsApi } from "./words-api.ts";

function WordRow({ word, onOpen }: { word: Word; onOpen: (key: string) => void }) {
  const place = placeOf(word);
  return (
    <tr>
      <td className={styles.page}>{word.group}</td>
      <th scope="row" className={styles.where}>
        <TextButton
          compact
          aria-label={copy.open(place)}
          onClick={() => {
            onOpen(word.key);
          }}
        >
          {place}
        </TextButton>
      </th>
      <td className={styles.text}>
        {word.now}
        {word.changed !== null && (
          <span className={styles.changed}>
            {copy.changed(whoWords(word.changed.by), shortDate(indiaDate(word.changed.at)))}
          </span>
        )}
        {word.on_site === false && <span className={styles.changed}>{copy.notOnSite}</span>}
      </td>
      <td>
        <Badge tone={word.reviewed ? "done" : "attention"}>
          {word.reviewed ? copy.review.reviewed : copy.review.notReviewed}
        </Badge>
      </td>
    </tr>
  );
}

/** What Find words looks in: a line's place and wordings, and "Not reviewed" for a line no copy review has read. */
const searchedFor = (word: Word): string =>
  `${placeOf(word)} ${word.now} ${word.text}${word.reviewed ? "" : ` ${copy.review.notReviewed}`}`;

const TABLE_COLUMNS: readonly Column<Word>[] = [
  { label: copy.columns.page, choice: (word) => word.group, sort: (word) => word.group, width: "short" },
  { label: copy.columns.where, sort: (word) => placeOf(word) },
  { label: copy.columns.wording },
  {
    label: copy.columns.review,
    choice: (word) => (word.reviewed ? copy.review.reviewed : copy.review.notReviewed),
    width: "state",
  },
];

/** The table of lines, found by page or by what they say, a page at a time. */
function WordsTable({ view, onOpen }: { view: TableView<Word>; onOpen: (key: string) => void }) {
  return (
    <>
      <Narrowing view={view} label={copy.narrow} className={styles.narrow} />
      <TableScroll labelledBy="words">
        <Table className={styles.table}>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((word) => (
              <WordRow key={word.key} word={word} onOpen={onOpen} />
            ))}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

function Words() {
  const [loaded, retry] = useLoad(wordsApi.words);
  /** Each line as its last change left it, so the table follows a change without reading the list again. */
  const [changed, setChanged] = useState<ReadonlyMap<string, Word>>(new Map());
  const [open, setOpen] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [said, say] = useSaid();
  const access = useAccess();
  const rows = loaded.state === "loaded" ? loaded.value.words.map((word) => changed.get(word.key) ?? word) : [];
  const view = useTableView(rows, TABLE_COLUMNS, { search: searchedFor });
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const opened = rows.find((word) => word.key === open);
  const keep = (word: Word) => {
    setChanged(new Map([...changed, [word.key, word]]));
  };
  const mayPublish = access.mayCall("POST /api/words/publish");
  const unpublished = rows.filter((word) => word.on_site === false).length;
  return (
    <>
      {/* Changes not yet on the site, in their notice above the list, as every page's notice stands. */}
      {unpublished > 0 && <LastPublished published={loaded.value.published} unpublished={unpublished} />}
      <Panel titleId="words" title={copy.title}>
        {mayPublish && !publishing && (
          <PageActions>
            <Button
              icon={ACTION_ICONS.send}
              variant="primary"
              size="small"
              onClick={() => {
                say(null);
                setPublishing(true);
              }}
            >
              {unpublished === 0 ? copy.publish.open : copy.publish.openCount(unpublished)}
            </Button>
          </PageActions>
        )}
        {unpublished === 0 && <LastPublished published={loaded.value.published} unpublished={unpublished} />}
        {publishing && (
          <PublishCheck
            unpublished={unpublished}
            onDone={() => {
              setPublishing(false);
              setChanged(new Map());
              say(copy.publish.done);
              retry();
            }}
            onBack={() => {
              setPublishing(false);
            }}
          />
        )}
        {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
        <WordsTable
          view={view}
          onOpen={(key) => {
            say(null);
            setOpen(key);
          }}
        />
        {opened !== undefined && (
          <FormDrawer
            title={placeOf(opened)}
            onClose={() => {
              setOpen(null);
            }}
          >
            <WordRecord word={opened} messages={loaded.value.messages} onSaved={keep} />
          </FormDrawer>
        )}
      </Panel>
    </>
  );
}

export function WordsScreen() {
  return (
    <div className={form.screen}>
      <Words />
    </div>
  );
}
