// A lead marked lost on their own page, without a contact to log, and one reopened, there or from the list.

import { CancelButton } from "@maneman/ui/CancelButton";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Refused } from "@maneman/ui/Refusal";
import { Button } from "@maneman/ui/Button";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import form from "@maneman/ui/forms.module.css";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { useId, useState } from "react";
import { clientsApi } from "../clients/index.ts";
import { leads } from "../content/leads.ts";
import { calledOf } from "../lib/called.ts";
import type { Lead, LeadChoices } from "./leads-api.ts";
import { LostFields, useLostAsked } from "./LostFields.tsx";

const copy = leads.lost;

export function MarkLost(props: {
  readonly lead: Lead;
  readonly choices: LeadChoices;
  readonly onSaved: () => void;
  readonly onClose: () => void;
}) {
  const { lead } = props;
  const id = useId();
  const asked = useLostAsked({ never: lead.no_contact });
  const [failed, setFailed] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const save = () =>
    once(async () => {
      const { said } = asked;
      if (said === null) return;
      setFailed(null);
      const { reason, objection, ...again } = said;
      const answer = await clientsApi.setLost(lead.id, {
        lost_reason: reason,
        ...(objection === undefined ? {} : { lost_objection: objection }),
        ...again,
      });
      if (answer.ok) props.onSaved();
      else setFailed(answer);
    });
  return (
    <FormDrawer
      title={copy.title(calledOf(lead.name, lead.mobile))}
      busy={busy}
      onClose={props.onClose}
      foot={
        <>
          <CancelButton />
          <Button
            type="submit"
            variant="primary"
            form={id}
            busy={busy}
            busyLabel={copy.saving}
            disabled={asked.said === null}
          >
            {copy.save}
          </Button>
        </>
      }
    >
      <form
        id={id}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className={form.fields}>
          <LostFields
            asked={asked}
            reasons={props.choices.lost_reasons}
            busy={busy}
            refused={(box) => boxError(copy.errors, failed, box === "try_on" ? box : `lost_${box}`)}
          />
        </div>
        <Refused failed={failed} errors={copy.errors} boxes={["lost_reason", "lost_objection", "try_on"]} />
      </form>
    </FormDrawer>
  );
}
