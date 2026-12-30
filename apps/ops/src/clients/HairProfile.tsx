// The client's hair profile, on their Pieces tab (docs/decisions/0106-a-clients-hair-profile.md): what is true now, a row
// each; what it was is in its history (./HairHistory.tsx). Each row is corrected from its own Change
// (docs/decisions/0314-change-everywhere-and-forms-in-a-grid.md; its box, ./ProfileBoxes.tsx), whose save sends the
// whole profile again as a new version.

import { errorText } from "@maneman/web-kit/refusal";
import { EditableRow } from "@maneman/ui/EditableRow";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { SectionHead } from "@maneman/ui/SectionHead";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import { useLoad } from "@maneman/ui/useLoad";
import { yearInIndia } from "@maneman/web-kit/dates";
import { bodyOf, fitOf, historyOf } from "@maneman/web-kit/hair-profile";
import { useCallback, useId, useRef, useState, type ReactNode } from "react";
import { type ClientHairProfile, type HairProfileView } from "../api.ts";
import { clients, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "../content.ts";
import { EDITING } from "../content/common.ts";
import { useAccess } from "../lib/access.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import form from "@maneman/ui/forms.module.css";
import styles from "./profile.module.css";
import { HairHistory } from "./HairHistory.tsx";
import { FIT_GROUPS, valueOf } from "./hair-values.ts";
import { draftOf, HISTORY_ROWS, productOptions, RowBox, type Draft, type Row } from "./ProfileBoxes.tsx";
import { Refusal } from "@maneman/ui/Refusal";
import { clientsApi } from "./clients-api.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { NoValue } from "@maneman/ui/NoValue";

const copy = clients.profile;

/** A row's Save, which keeps the whole profile as a new version. */
const WORDS = { ...EDITING, save: copy.save };

/** A value as a row draws it, the gap as NoValue. */
const drawn = (value: string): ReactNode => (value === clients.unknown ? <NoValue /> : value);

type GroupName = keyof typeof copy.groups;

/** The headings a profile is corrected under, each with its rows: a transplant's year only where one was tried. */
function groupsToCorrect(latest: HairProfileView | null): readonly { name: GroupName; rows: readonly Row[] }[] {
  const transplant = latest?.history?.remedies.includes("transplant") ?? false;
  return [
    ...FIT_GROUPS,
    { name: "history", rows: HISTORY_ROWS.filter((row) => row !== "transplant_year" || transplant) },
  ];
}

/** A heading and its rows, which it names for a screen reader. */
function Group(props: { name: GroupName; children: ReactNode }) {
  const id = useId();
  return (
    <div className={styles.group} role="group" aria-labelledby={id}>
      <SectionHead size="group" level={3} id={id} title={copy.groups[props.name]} />
      {props.children}
    </div>
  );
}

/**
 * The latest profile, a row each, each corrected from its own Change: the whole profile sent again as a new version,
 * from the version its box opened on, so one recorded meanwhile is never silently replaced.
 */
function LatestRows(props: {
  clientId: string;
  page: ClientHairProfile;
  mayCorrect: boolean;
  onSaved: (page: ClientHairProfile) => void;
  /** Another version became the latest while a row was open: the profile is to be read again. */
  onMoved: () => void;
}) {
  const { page } = props;
  const latest = page.latest;
  const products = productOptions(page.products, latest);
  /** The version this page made last, over which what it replaced is put back. */
  const made = useRef<string | null>(null);
  const save = async (row: Row, draft: Draft): Promise<string | null> => {
    const thisYear = yearInIndia(apiNow());
    const fit = fitOf(draft.fit);
    const history = historyOf(draft.history, thisYear);
    if (fit === null || history === null) return copy.invalid;
    const answer = await clientsApi.correctHairProfile(props.clientId, bodyOf(fit, history, draft.basedOn));
    if (answer.ok) {
      made.current = answer.body.latest?.id ?? null;
      props.onSaved(answer.body);
      return null;
    }
    if (answer.status === 409) {
      props.onMoved();
      return copy.moved;
    }
    if (answer.status === 400 && answer.fields.length > 0) return refusedIn(row, answer.fields);
    return errorText(
      { not_permitted: NOT_PERMITTED, offline: OFFLINE, unconfirmed: UNCONFIRMED, unknown: copy.failed },
      answer,
    );
  };
  return (
    <div className={styles.rows}>
      {groupsToCorrect(latest).map((group) => (
        <Group key={group.name} name={group.name}>
          {group.rows.map((row) => (
            <EditableRow<Draft>
              key={row}
              label={copy.rows[row]}
              words={WORDS}
              mayChange={props.mayCorrect}
              value={drawn(valueOf(row, latest))}
              start={() => draftOf(latest)}
              save={(draft) => save(row, draft)}
              undo={latest !== null && (() => () => save(row, { ...draftOf(latest), basedOn: made.current }))}
            >
              {(control, draft, setDraft) => (
                <RowBox row={row} control={control} draft={draft} setDraft={setDraft} products={products} />
              )}
            </EditableRow>
          ))}
        </Group>
      ))}
    </div>
  );
}

/**
 * What a refusal says on the row being changed: "Check this field" where the field refused is its own, or the other
 * rows' names, where a value already recorded there is what the API would not take.
 */
function refusedIn(row: Row, fields: readonly string[]): string {
  const others = fields
    .map((field) => field.slice(field.lastIndexOf(".") + 1))
    .filter((name): name is Row => name !== row && Object.hasOwn(copy.rows, name))
    .map((name) => copy.rows[name]);
  return others.length === 0 ? copy.invalid : copy.invalidIn(others);
}

/** Said where the keyboard lands once the profile is read again, since the row it was in went with what it read. */
function Moved() {
  const note = useFocusOnMount<HTMLDivElement>();
  return (
    <div ref={note} tabIndex={-1}>
      <Refusal className={form.error} said={copy.moved} />
    </div>
  );
}

export function HairProfile({ clientId }: { clientId: string }) {
  const load = useCallback(() => clientsApi.clientHairProfile(clientId), [clientId]);
  const [loaded, retry, answered] = useLoad(load);
  // A correction refused because another version became the latest meanwhile: the profile was read again.
  const [moved, setMoved] = useState(false);
  const mayCorrect = useAccess().mayCall("POST /api/clients/{id}/hair-profile");

  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;

  const page = loaded.value;
  return (
    <Panel
      titleId="hair-profile-title"
      title={copy.title}
      actions={page.versions.length > 0 && <HairHistory versions={page.versions} />}
    >
      {moved && <Moved />}
      {page.latest === null && <Note>{copy.none}</Note>}
      {(page.latest !== null || mayCorrect) && (
        <LatestRows
          clientId={clientId}
          page={page}
          mayCorrect={mayCorrect}
          onSaved={(next) => {
            answered(next);
            setMoved(false);
          }}
          onMoved={() => {
            setMoved(true);
            retry();
          }}
        />
      )}
    </Panel>
  );
}
