// What starts a flow ops made and whom it is for, in its drawer (./StepDrawer.tsx): each start is changed where it reads,
// taken out or added to, as a branch's conditions are (./BranchRows.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ICONS } from "@maneman/brand/icons";
import { AddForm } from "@maneman/ui/AddForm";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { EditableRow } from "@maneman/ui/EditableRow";
import { ChoiceOptions, Field, Select, type FieldControl } from "@maneman/ui/Field";
import { IconButton } from "@maneman/ui/IconButton";
import { ReadRow } from "@maneman/ui/RecordRows";
import { Refusal } from "@maneman/ui/Refusal";
import { PanelFailed } from "@maneman/ui/States";
import { TextButton } from "@maneman/ui/TextLink";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import form from "@maneman/ui/forms.module.css";
import type { StartEvent } from "@rules/policy/flow-starts.ts";
import type { FlowDefinition } from "@rules/policy/flows.ts";
import { useEffect, useRef, useState } from "react";
import { campaignLinksApi } from "../campaign-links/index.ts";
import { DRAFT_ROW } from "./draft-row.ts";
import { drawers, editing as words } from "../content/flow-drawers.ts";
import { startRows as copy } from "../content/flow-making.ts";
import { flowPage } from "../content/flows.ts";
import { useIsPhone } from "../lib/media.ts";
import list from "../lib/moves.module.css";
import { useListKeyboard } from "../lib/useListKeyboard.ts";
import { fallLine } from "./drawer-words.ts";
import type { Editing } from "./editing.ts";
import { FindStart, FindStartInRow, NO_START, startChosen, type StartDraft } from "./FindStart.tsx";
import type { FlowPage, FlowView } from "./flow-view.ts";
import { flowsApi, type FlowSummary } from "./flows-api.ts";
import { KeySelect } from "./KeySelect.tsx";
import {
  asksOfLostStart,
  asksOfNoVisit,
  NEW_OFTEN,
  oftenAfter,
  oftenOf,
  onlyBeside,
  onlyChoices,
  onlyKey,
  onlyName,
  onlyOf,
  onlyOptions,
  startChanged,
  startName,
  tooWords,
  type NamedLink,
  type OftenDraft,
} from "./starts.ts";
import { lower, oftenWords } from "./step-words.ts";
import { useAddedBox } from "./useAddedBox.ts";
import { FallLink } from "./WayRows.tsx";
import styles from "./step-drawer.module.css";

type Start = FlowDefinition["starts"][number];

/** Why a flow may not start so; null where it may. */
function refusedStart(editing: Editing, was: FlowDefinition, now: FlowDefinition): string | null {
  if (asksOfNoVisit(now) && !asksOfNoVisit(was)) return copy.wrong.visits;
  return editing.allows(now) && !asksOfLostStart(was, now) ? null : copy.wrong.asked;
}

/** The start in its box, and how often it may take someone, in the words of the start chosen last. */
interface Draft extends OftenDraft {
  readonly start: StartDraft;
}

const draftOf = ({ event, often }: Start): Draft => ({
  start: startChosen(event as StartEvent),
  about: event as StartEvent,
  often,
  isPicked: false,
});

const withStart = (draft: Draft, start: StartDraft): Draft => ({ ...draft, ...oftenAfter(draft, start.event), start });

function OftenBox(props: {
  readonly control: FieldControl | { readonly "aria-label": string };
  readonly draft: Draft;
  readonly onDraft: (next: Draft) => void;
}) {
  const { control, draft, onDraft } = props;
  const { about: event } = draft;
  const offered = oftenOf(event);
  // One a copy holds stays, though no new start is offered it.
  const all = offered.includes(draft.often) ? offered : [draft.often, ...offered];
  return (
    <Select
      {...control}
      value={draft.often}
      onChange={({ target }) => {
        onDraft({ ...draft, often: target.value as Start["often"], isPicked: true });
      }}
    >
      <ChoiceOptions choices={all.map((often) => [often, oftenWords({ event, often })] as const)} />
    </Select>
  );
}

interface StartsProps {
  readonly page: FlowPage;
  /** The other flows, for those that start then too; none until they are read. */
  readonly flows: readonly FlowSummary[];
}

function StartRow({ page: { flow, editing }, flows, at }: StartsProps & { readonly at: number }) {
  const { definition } = flow;
  const start = definition.starts[at];
  if (start === undefined) return null;
  const event = start.event as StartEvent;
  const too = (of: StartEvent | null) => (of === null ? undefined : tooWords(flows, of, definition.only_for));
  const taken = definition.starts.map((each) => each.event as StartEvent).filter((each) => each !== event);
  const line = too(event);
  return (
    <EditableRow<Draft>
      item
      className={list.row}
      label={at === 0 ? copy.when : copy.orWhen}
      {...DRAFT_ROW}
      mayChange={editing !== null}
      value={
        <>
          {startName(event)}
          <span className={styles.sub}>{oftenWords(start)}</span>
          {line !== undefined && <span className={styles.sub}>{line}</span>}
        </>
      }
      now={`${startName(event)}, ${lower(oftenWords(start))}`}
      start={() => draftOf(start)}
      save={async ({ start: { event: chosen }, often }) => {
        if (chosen === null) return copy.wrong.starts;
        if (editing === null || (chosen === event && often === start.often)) return null;
        const now = startChanged(definition, at, { event: chosen, often });
        return refusedStart(editing, definition, now) ?? editing.keep(now);
      }}
    >
      {(control, draft, type) => (
        <span className={styles.boxes}>
          <FindStartInRow
            control={control}
            draft={draft.start}
            onDraft={(next) => {
              type(withStart(draft, next));
            }}
            flows={flows}
            taken={taken}
            too={too(draft.start.event)}
          />
          <OftenBox control={{ "aria-label": copy.often }} draft={draft} onDraft={type} />
        </span>
      )}
    </EditableRow>
  );
}

function AddStart({ page, editing, flows, onDone }: StartsProps & { editing: Editing; onDone: () => void }) {
  const { definition } = page.flow;
  const [draft, setDraft] = useState<Draft>({ start: NO_START, ...NEW_OFTEN });
  const [refused, setRefused] = useState<string | null>(null);
  const { event } = draft.start;
  return (
    <AddForm
      title={copy.add}
      words={copy}
      errors={{ ...editing.errors, starts: refused ?? copy.wrong.starts }}
      boxes={["starts"]}
      missing={event === null ? "starts" : null}
      send={async () => {
        setRefused(null);
        if (event === null) return { ok: false, code: "invalid_request", fields: ["starts"] };
        const now = startChanged(definition, definition.starts.length, { event, often: draft.often });
        const why = refusedStart(editing, definition, now);
        if (why === null) return editing.send(now);
        setRefused(why);
        return { ok: false, code: "invalid_request", fields: ["starts"] };
      }}
      onAdded={onDone}
      onCancel={onDone}
    >
      <div className={form.fields}>
        <Field
          label={copy.orWhen}
          className={form.wide}
          box="starts"
          hint={event === null ? undefined : tooWords(flows, event, definition.only_for)}
        >
          {(control) => (
            <FindStart
              control={control}
              draft={draft.start}
              onDraft={(next) => {
                setRefused(null);
                setDraft(withStart(draft, next));
              }}
              flows={flows}
              taken={definition.starts.map((each) => each.event as StartEvent)}
            />
          )}
        </Field>
        <Field label={copy.often} className={form.field}>
          {(control) => <OftenBox control={control} draft={draft} onDraft={setDraft} />}
        </Field>
      </div>
    </AddForm>
  );
}

function AddStartRow({ page, flows, editing }: StartsProps & { editing: Editing }) {
  const [adding, setAdding] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const wasAdding = useRef(false);
  // The button and the form stand in each other's place, so the keyboard goes to whichever has come.
  useEffect(() => {
    if (adding !== wasAdding.current) holder.current?.querySelector<HTMLElement>("input, button")?.focus();
    wasAdding.current = adding;
  }, [adding]);
  return (
    <div className={styles.addCondition} ref={holder}>
      {adding ? (
        <AddStart
          page={page}
          editing={editing}
          flows={flows}
          onDone={() => {
            setAdding(false);
          }}
        />
      ) : (
        <Button
          variant="secondary"
          size="small"
          icon={ACTION_ICONS.plus}
          onClick={() => {
            setAdding(true);
          }}
        >
          {copy.add}
        </Button>
      )}
    </div>
  );
}

function Starts({ page, flows }: StartsProps) {
  const { editing, flow } = page;
  const { starts } = flow.definition;
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const keyboard = useListKeyboard<HTMLOListElement>(busy);
  const mayRemove = editing !== null && starts.length > 1;
  const remove = (at: number) =>
    once(async () => {
      if (editing === null) return;
      setRefused(null);
      const now = startChanged(flow.definition, at, null);
      setRefused(refusedStart(editing, flow.definition, now) ?? (await editing.keep(now)));
    });
  return (
    <>
      <ol {...keyboard} className={styles.items}>
        {starts.map(({ event }, at) => (
          <li key={event} className={mayRemove ? list.item : undefined}>
            <StartRow page={page} flows={flows} at={at} />
            {mayRemove && (
              <span className={list.moves} data-moves="">
                <IconButton
                  className={list.move}
                  d={ICONS.cross}
                  size="small"
                  label={copy.remove(startName(event as StartEvent))}
                  disabled={busy}
                  onClick={() => void remove(at)}
                />
              </span>
            )}
          </li>
        ))}
      </ol>
      {refused !== null && <Refusal className={form.error} said={refused} />}
      {editing !== null && <AddStartRow page={page} flows={flows} editing={editing} />}
    </>
  );
}

/** The boxes of whom it is for, all of which are true of someone it takes; everyone where the only one is empty. */
function OnlyBoxes(props: {
  readonly flow: FlowView;
  readonly control: FieldControl;
  readonly draft: readonly string[];
  readonly type: (next: readonly string[]) => void;
}) {
  const { flow, control, draft, type } = props;
  const isPhone = useIsPhone();
  // The campaign links join the choices as they come, so the boxes never wait for them.
  const [loaded, retry] = useLoad(campaignLinksApi.list);
  const standing = (valueOfLoad(loaded)?.links ?? []).filter(({ retired_at: retired }) => retired === null);
  const named: readonly NamedLink[] = [...flow.campaign_links, ...standing];
  const last = useAddedBox<HTMLSpanElement>(draft.length);
  const events = flow.definition.starts.map(({ event }) => event as StartEvent);
  const offered = onlyChoices(events, standing);
  const isEveryone = draft.length === 1 && draft[0] === "";
  // The box left at "Choose" is the one refused, wherever it stands.
  const wrong = control["aria-invalid"] === true ? Math.max(draft.indexOf(""), 0) : null;
  return (
    <span className={styles.boxes}>
      {draft.map((key, at) => {
        const box = {
          ...(at === 0 ? { id: control.id } : { "aria-label": copy.andAnother }),
          "aria-describedby": at === wrong ? control["aria-describedby"] : undefined,
          "aria-invalid": at === wrong || undefined,
        };
        const choose = (next: string) => {
          type(draft.with(at, next));
        };
        const choices = onlyBeside(offered, draft, at);
        return (
          <span key={String(at)} className={styles.pair} ref={at === draft.length - 1 ? last : null}>
            {draft.length === 1 ? (
              <Select
                {...box}
                value={key}
                onChange={({ target }) => {
                  choose(target.value);
                }}
              >
                <ChoiceOptions choices={onlyOptions(choices, named)} />
              </Select>
            ) : (
              <KeySelect
                control={box}
                value={key}
                choices={choices.map((only) => [onlyKey(only), onlyName(only, named)] as const)}
                onChange={choose}
              />
            )}
            {draft.length > 1 && (
              <IconButton
                d={ICONS.cross}
                size="small"
                label={words.removeAsk}
                onClick={(event) => {
                  // The first box stays whichever goes, and takes the keyboard.
                  event.currentTarget.closest("form")?.querySelector("select")?.focus();
                  type(draft.toSpliced(at, 1));
                }}
              />
            )}
          </span>
        );
      })}
      {!isEveryone && !draft.includes("") && onlyBeside(offered, [...draft, ""], draft.length).length > 0 && (
        <TextButton
          compact={!isPhone}
          onClick={() => {
            type([...draft, ""]);
          }}
        >
          {copy.andAnother}
        </TextButton>
      )}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
    </span>
  );
}

function OnlyRow({ page: { flow, editing } }: { page: FlowPage }) {
  const { definition, campaign_links: links } = flow;
  const { only_for: only } = definition;
  const said = only.map((each) => onlyName(each, links));
  return (
    <EditableRow<readonly string[]>
      item
      label={copy.onlyFor}
      {...DRAFT_ROW}
      mayChange={editing !== null}
      value={
        only.length === 0
          ? flowPage.everyone
          : said.map((who, at) => (
              <span key={who} className={styles.line}>
                {at === 0 ? who : copy.and(lower(who))}
              </span>
            ))
      }
      start={() => (only.length === 0 ? [""] : only.map(onlyKey))}
      save={async (draft) => {
        if (draft.length > 1 && draft.includes("")) return copy.wrong.who;
        const now = { ...definition, only_for: draft.filter((key) => key !== "").map(onlyOf) };
        return editing?.allows(now) === true ? editing.keep(now) : null;
      }}
    >
      {(control, draft, type) => <OnlyBoxes flow={flow} control={control} draft={draft} type={type} />}
    </EditableRow>
  );
}

export function StartRows({ page }: { page: FlowPage }) {
  const { flow, tree } = page;
  const [loaded, retry] = useLoad(flowsApi.flows);
  const others = (valueOfLoad(loaded)?.flows ?? []).filter(({ id }) => id !== flow.id);
  return (
    <>
      <Starts page={page} flows={others} />
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      <div className={classes(form.record, page.editing !== null && styles.after)}>
        <OnlyRow page={page} />
        {tree.falls.map((drop, at) => (
          <ReadRow
            key={drop.fall.id}
            label={at === 0 ? drawers.fallOffs : ""}
            value={
              <FallLink page={page} drop={drop}>
                {fallLine(flow, drop)}
              </FallLink>
            }
          />
        ))}
        {flow.in_it !== null && <ReadRow label={drawers.inItNow} value={drawers.clients(flow.in_it)} />}
      </div>
    </>
  );
}
