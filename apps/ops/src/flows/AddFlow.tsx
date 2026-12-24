// A flow added: empty, with what starts it and whom it is for, or a copy of another. Nothing goes from it until it is
// published.

import { AddForm } from "@maneman/ui/AddForm";
import { ChoiceOptions, Field, Select, TextInput } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { PanelFailed } from "@maneman/ui/States";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { LONGEST_NAME } from "@rules/policy/flow-edits.ts";
import type { StartEvent } from "@rules/policy/flow-starts.ts";
import type { OnlyFor } from "@rules/policy/flows.ts";
import { useState } from "react";
import { campaignLinksApi } from "../campaign-links/campaign-links-api.ts";
import { making as copy } from "../content/flow-making.ts";
import { flowPath, go } from "../route.ts";
import { copyFlow } from "./copying.ts";
import { FindStart, NO_START, type StartDraft } from "./FindStart.tsx";
import { flowsApi, type FlowSummary } from "./flows-api.ts";
import { sayAt } from "./just-made.ts";
import { oftenOf, onlyChoices, onlyKey, onlyOptions, tooWords } from "./starts.ts";

interface OnlyProps {
  readonly event: StartEvent | null;
  readonly only: OnlyFor | null;
  readonly onOnly: (only: OnlyFor | null) => void;
}

/**
 * Whom it is for: everyone, or one of those there are; more are added on the flow's own page. The campaign links join
 * the choices as they come, so the box never waits for them.
 */
function OnlyForBox({ event, only, onOnly }: OnlyProps) {
  const [loaded, retry] = useLoad(campaignLinksApi.list);
  const links = (valueOfLoad(loaded)?.links ?? []).filter(({ retired_at: retired }) => retired === null);
  const offered = onlyChoices(event === null ? [] : [event], links);
  return (
    <Field label={copy.onlyFor} className={form.field} box="only_for">
      {(control) => (
        <>
          <Select
            {...control}
            value={only === null ? "" : onlyKey(only)}
            onChange={({ target }) => {
              onOnly(offered.find((each) => onlyKey(each) === target.value) ?? null);
            }}
          >
            <ChoiceOptions choices={onlyOptions(offered, links)} />
          </Select>
          {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
        </>
      )}
    </Field>
  );
}

function StartBoxes(
  props: OnlyProps & {
    readonly flows: readonly FlowSummary[];
    readonly start: StartDraft;
    readonly onStart: (start: StartDraft) => void;
  },
) {
  const { flows, start, onStart, event, only, onOnly } = props;
  const too = event === null ? undefined : tooWords(flows, event, only === null ? [] : [only]);
  return (
    <>
      <Field label={copy.starts} className={form.wide} box="starts" hint={too}>
        {(control) => <FindStart control={control} draft={start} onDraft={onStart} flows={flows} />}
      </Field>
      <OnlyForBox event={event} only={only} onOnly={onOnly} />
    </>
  );
}

export function AddFlow({ flows, onCancel }: { flows: readonly FlowSummary[]; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [from, setFrom] = useState("");
  const [start, setStart] = useState(NO_START);
  const [only, setOnly] = useState<OnlyFor | null>(null);
  const { event } = start;
  const missingStart = from === "" && event === null ? "starts" : null;
  const missing = name.trim() === "" ? "name" : missingStart;
  const send = () =>
    from === "" && event !== null
      ? flowsApi.add({
          name: name.trim(),
          starts: [{ event, often: oftenOf(event)[0] }],
          only_for: only === null ? [] : [only],
        })
      : copyFlow(from, name.trim());
  return (
    <AddForm
      title={copy.add}
      words={copy}
      errors={copy.errors}
      boxes={["name", "starts"]}
      missing={missing}
      send={send}
      onAdded={({ flow }) => {
        const path = flowPath(flow.id);
        sayAt(path, from === "" ? copy.added : copy.copied);
        go(path);
      }}
      onCancel={onCancel}
    >
      <div className={form.fields}>
        <Field label={copy.name} className={form.field} box="name">
          {(control) => (
            <TextInput
              {...control}
              maxLength={LONGEST_NAME}
              value={name}
              onChange={({ target }) => {
                setName(target.value);
              }}
            />
          )}
        </Field>
        <Field label={copy.from} className={form.field}>
          {(control) => (
            <Select
              {...control}
              value={from}
              onChange={({ target }) => {
                setFrom(target.value);
              }}
            >
              <ChoiceOptions
                choices={[
                  ["", copy.empty],
                  ...flows.filter(({ copyable }) => copyable).map(({ id, name: called }) => [id, called] as const),
                ]}
              />
            </Select>
          )}
        </Field>
        {from === "" && (
          <StartBoxes
            flows={flows}
            start={start}
            onStart={(next) => {
              setStart(next);
              // One no longer offered for this start is not kept unseen.
              if (next.event === null || typeof only !== "string") return;
              if (!onlyChoices([next.event], []).includes(only)) setOnly(null);
            }}
            event={event}
            only={only}
            onOnly={setOnly}
          />
        )}
      </div>
    </AddForm>
  );
}
