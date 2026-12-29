// Settings · Services and fees: each add-on's own panel (docs/decisions/0431-add-ons.md), every value changed where it
// reads, and the visits where its price or length differ. Its prices are the price book's, dated as every price is
// (./PriceRow.tsx); the rest changes from now on. Until it has both a price and a length, no one is offered it. A new
// one is added from the page's head (./AddAddOn.tsx), a visit that differs from its panel's head, each in a drawer.

import { isFocusFree } from "@maneman/ui/arrival";
import { VERBS } from "@maneman/brand/action-icons";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { EditableRow } from "@maneman/ui/EditableRow";
import { Checkbox, Select } from "@maneman/ui/Field";
import { Panel } from "@maneman/ui/Panel";
import { SectionHead } from "@maneman/ui/SectionHead";
import { SettingPairs } from "@maneman/ui/ValueRow";
import { Toast } from "@maneman/ui/Toast";
import { errorText } from "@maneman/web-kit/refusal";
import { ADD_ON_VISITS, addOnItem, type AddOnVisit } from "@rules/policy/add-ons.ts";
import { useEffect, useRef, type ReactNode } from "react";
import type { ServiceCatalogue } from "../api.ts";
import { EDITING } from "../content/common.ts";
import { settings } from "../content/settings.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { AddAddOn } from "./AddAddOn.tsx";
import {
  AddVisit,
  differingVisits,
  inForce,
  MinutesBox,
  OwnVisit,
  visitChoices,
  type AddOn,
  type Usual,
} from "./AddOnVisits.tsx";
import { PriceRow } from "./PriceRow.tsx";
import { pricesApi } from "./prices-api.ts";
import styles from "./add-on-panels.module.css";

const copy = settings.services.addOns;
const errors = { ...settings.services.errors, ...copy.errors };

type Change = Parameters<typeof pricesApi.changeAddOn>[1];

interface RowProps {
  readonly addOn: AddOn;
  readonly mayChange: boolean;
  readonly onChanged: (catalogue: ServiceCatalogue) => void;
}

/** One of an add-on's own values, changed from now on: the row's draft sent as the change it makes. */
function ChangeRow<Draft>(
  props: RowProps & {
    readonly label: string;
    readonly value: string;
    readonly unit?: string;
    readonly start: () => Draft;
    readonly undo?: false | undefined;
    readonly change: (draft: Draft) => Change;
    readonly children: (control: { readonly id: string }, draft: Draft, setDraft: (next: Draft) => void) => ReactNode;
  },
) {
  return (
    <EditableRow<Draft>
      label={props.label}
      words={EDITING}
      mayChange={props.mayChange}
      value={props.value}
      unit={props.unit}
      start={props.start}
      undo={props.undo}
      save={async (draft) => {
        const answer = await pricesApi.changeAddOn(props.addOn.code, props.change(draft));
        if (!answer.ok) return errorText(errors, answer);
        props.onChanged(answer.body);
        return null;
      }}
    >
      {props.children}
    </EditableRow>
  );
}

function LengthRow(props: RowProps) {
  const { minutes } = props.addOn;
  return (
    <ChangeRow<string>
      {...props}
      label={settings.services.rows.length}
      value={minutes === null ? copy.notSet : settings.services.minutes(minutes)}
      unit={settings.services.unit}
      start={() => (minutes === null ? "" : String(minutes))}
      undo={minutes === null ? false : undefined}
      change={(typed) => ({ minutes: Number(typed) })}
    >
      {(control, typed, type) => <MinutesBox control={control} value={typed} onType={type} />}
    </ChangeRow>
  );
}

function GoesWithRow(props: RowProps) {
  return (
    <ChangeRow<readonly AddOnVisit[]>
      {...props}
      label={copy.rows.goesWith}
      value={copy.goesWith(props.addOn.goes_with.map((kind) => copy.kindsOf[kind]))}
      start={() => props.addOn.goes_with}
      change={(ticked) => ({ goes_with: [...ticked] })}
    >
      {(control, ticked, tick) => (
        <span className={styles.ticks} id={control.id}>
          {ADD_ON_VISITS.map((kind) => (
            <Checkbox
              key={kind}
              label={copy.kindsOf[kind]}
              checked={ticked.includes(kind)}
              onChange={() => {
                tick(ADD_ON_VISITS.filter((each) => (each === kind) !== ticked.includes(each)));
              }}
            />
          ))}
        </span>
      )}
    </ChangeRow>
  );
}

function KitRow(props: RowProps & { readonly kit: ServiceCatalogue["kit"] }) {
  const { consumable } = props.addOn;
  return (
    <ChangeRow<string>
      {...props}
      label={copy.rows.kit}
      value={consumable?.name ?? copy.nothing}
      start={() => consumable?.code ?? ""}
      change={(code) => ({ consumable: code === "" ? null : code })}
    >
      {(control, code, choose) => (
        <Select
          {...control}
          value={code}
          onChange={(event) => {
            choose(event.target.value);
          }}
        >
          <option value="">{copy.nothing}</option>
          {props.kit.map((item) => (
            <option key={item.code} value={item.code}>
              {item.name}
            </option>
          ))}
        </Select>
      )}
    </ChangeRow>
  );
}

function OfferedRow(props: RowProps & { readonly isSet: boolean }) {
  const { offered } = props.addOn;
  const shown = offered ? copy.on : copy.off;
  return (
    <ChangeRow<string>
      {...props}
      label={copy.rows.offered}
      value={props.isSet ? shown : copy.waiting}
      start={() => (offered ? "on" : "off")}
      change={(chosen) => ({ offered: chosen === "on" })}
    >
      {(control, chosen, choose) => (
        <Select
          {...control}
          value={chosen}
          onChange={(event) => {
            choose(event.target.value);
          }}
        >
          <option value="on">{copy.on}</option>
          <option value="off">{copy.off}</option>
        </Select>
      )}
    </ChangeRow>
  );
}

/**
 * The panel's heading, which takes the keyboard as the head's Add a visit goes, once the last visit is added: read as
 * the button goes, since the page may be read again well before it is drawn again.
 */
function useHeadingAfter(isOffered: boolean) {
  const heading = useRef<HTMLHeadingElement>(null);
  const wasOffered = useRef(isOffered);
  useEffect(() => {
    if (wasOffered.current && !isOffered && isFocusFree()) heading.current?.focus();
    wasOffered.current = isOffered;
  }, [isOffered]);
  return heading;
}

/** The panel head's Add a visit, named by its add-on as the panels are many. */
function AddVisitButton(props: {
  readonly addOn: AddOn;
  readonly choices: ReturnType<typeof visitChoices>;
  readonly usual: Usual;
  readonly refresh: () => Promise<void>;
  readonly say: (words: string) => void;
}) {
  const { addOn } = props;
  return (
    <DrawerButton size="small" icon={VERBS.add} label={copy.addVisitTo(addOn.name)}>
      {(close) => (
        <AddVisit
          addOn={addOn}
          choices={props.choices}
          usual={props.usual}
          onAdded={async () => {
            close();
            await props.refresh();
            props.say(copy.visitAdded);
          }}
          onCancel={close}
        />
      )}
    </DrawerButton>
  );
}

function AddOnPanel(props: {
  readonly addOn: AddOn;
  readonly catalogue: ServiceCatalogue;
  readonly onChanged: (catalogue: ServiceCatalogue) => void;
  readonly refresh: () => Promise<void>;
  readonly say: (words: string) => void;
}) {
  const { addOn, catalogue } = props;
  const access = useAccess();
  const mayPrice = access.mayCall("POST /api/prices");
  const mayChange = access.mayCall("PATCH /api/add-ons/{code}");
  const usual: Usual = { price: inForce(addOn.prices), minutes: addOn.minutes, today: catalogue.today };
  // Each visit differs from its usual price and length, so there is nothing to differ from until both are set.
  const isSet = usual.price !== undefined && usual.minutes !== null;
  const mayDiffer = isSet && mayPrice && mayChange;
  const choices = visitChoices(addOn, catalogue);
  const offersVisit = mayDiffer && choices.length > 0;
  const heading = useHeadingAfter(offersVisit);
  const differing = isSet ? differingVisits(addOn, catalogue) : [];
  const row = { addOn, mayChange, onChanged: props.onChanged };
  return (
    <Panel
      titleId={`add-on-${addOn.code}`}
      title={addOn.name}
      headingRef={heading}
      actions={offersVisit && <AddVisitButton {...{ addOn, choices, usual }} refresh={props.refresh} say={props.say} />}
    >
      <SettingPairs>
        <div>
          <PriceRow
            label={settings.services.rows.price}
            item={addOnItem(addOn.code)}
            tier="standard"
            prices={addOn.prices}
            today={catalogue.today}
            mayChange={mayPrice}
            onSaved={props.refresh}
            unpriced={settings.services.unpriced}
          />
        </div>
        <LengthRow {...row} />
        <GoesWithRow {...row} />
        <KitRow {...row} kit={catalogue.kit} />
        <OfferedRow {...row} isSet={isSet} />
      </SettingPairs>
      {differing.length > 0 && (
        <div className={styles.differentFor}>
          <SectionHead size="group" level={3} title={copy.differentFor} />
          <SettingPairs>
            {differing.map((visit) => (
              <OwnVisit
                key={`${visit.service.kind}/${visit.service.tier}`}
                addOn={addOn}
                visit={visit}
                usual={usual}
                mayChange={mayDiffer}
                refresh={props.refresh}
              />
            ))}
          </SettingPairs>
        </div>
      )}
    </Panel>
  );
}

export function AddOnPanels(props: {
  readonly catalogue: ServiceCatalogue;
  readonly onChanged: (catalogue: ServiceCatalogue) => void;
  readonly refresh: () => Promise<void>;
}) {
  const [said, say] = useSaid();
  const mayAdd = useAccess().mayCall("POST /api/add-ons");
  return (
    <>
      {mayAdd && (
        <PageActions>
          <DrawerButton variant="primary" label={copy.add}>
            {(close) => (
              <AddAddOn
                catalogue={props.catalogue}
                onAdded={(catalogue) => {
                  close();
                  props.onChanged(catalogue);
                  say(copy.added);
                }}
                onCancel={close}
              />
            )}
          </DrawerButton>
        </PageActions>
      )}
      {props.catalogue.add_ons.map((addOn) => (
        <AddOnPanel
          key={addOn.code}
          addOn={addOn}
          catalogue={props.catalogue}
          onChanged={props.onChanged}
          refresh={props.refresh}
          say={say}
        />
      ))}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </>
  );
}
