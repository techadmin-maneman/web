// What the client decided at a consultation and fit in one visit, asked as ops close it by hand where the technician's
// phone never sent it (docs/decisions/0401-what-was-fitted-is-asked.md): the hair patch, fitted then or its first fit to
// be booked, or that they decided against it, and what closing does next. Our words: no board draws it.

import { ChoiceGroup, Radio } from "@maneman/ui/Field";
import { useId } from "react";
import { type CloseAsks, type HandClose } from "../api.ts";
import { clients } from "../content.ts";
import form from "@maneman/ui/forms.module.css";

const copy = clients.visits.handClose;

export type ClientChoice = NonNullable<HandClose["choice"]>;
type FitAsked = NonNullable<CloseAsks["fit"]>;

const productOf = (choice: ClientChoice | null): string | null =>
  choice !== null && "product" in choice ? choice.product : null;
const isLater = (choice: ClientChoice | null): boolean => choice !== null && "fit_later" in choice;

/** What closing does for the client, once they are said to have chosen. */
function endsOf(choice: ClientChoice, fit: FitAsked): string {
  const { ends } = copy.choice;
  if ("declined" in choice) return fit.paid ? ends.declinedPaid : ends.declined;
  if ("fit_later" in choice) return fit.paid ? ends.laterPaid : ends.later;
  const name = fit.hair_patches.find((each) => each.tier === choice.product)?.name ?? choice.product;
  return fit.paid ? ends.paid(name) : ends.fitted(name);
}

export function CloseVisitChoice({
  fit,
  choice,
  busy,
  error,
  onChoose,
}: {
  fit: FitAsked;
  choice: ClientChoice | null;
  busy: boolean;
  error: string | null;
  onChoose: (choice: ClientChoice) => void;
}) {
  const id = useId();
  const product = productOf(choice);
  const ends = choice === null ? undefined : endsOf(choice, fit);
  return (
    <>
      <ChoiceGroup
        className={form.choices}
        legend={copy.choice.legend}
        hint={product === null ? ends : undefined}
        error={error}
        disabled={busy}
      >
        {fit.hair_patches.map((each) => (
          <Radio
            key={each.tier}
            label={each.name}
            name={`${id}-choice`}
            checked={product === each.tier}
            onChange={() => {
              onChoose(isLater(choice) ? { product: each.tier, fit_later: true } : { product: each.tier });
            }}
          />
        ))}
        <Radio
          label={copy.choice.declined}
          name={`${id}-choice`}
          checked={choice !== null && "declined" in choice}
          onChange={() => {
            onChoose({ declined: true });
          }}
        />
      </ChoiceGroup>
      {product !== null && (
        <ChoiceGroup className={form.choices} legend={copy.choice.when} hint={ends} disabled={busy}>
          <Radio
            label={copy.choice.fitted}
            name={`${id}-when`}
            checked={!isLater(choice)}
            onChange={() => {
              onChoose({ product });
            }}
          />
          <Radio
            label={copy.choice.later}
            name={`${id}-when`}
            checked={isLater(choice)}
            onChange={() => {
              onChoose({ product, fit_later: true });
            }}
          />
        </ChoiceGroup>
      )}
    </>
  );
}
