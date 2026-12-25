// The hair profile's second page (./Profile.tsx): the base, the colour and style the hair patch is matched to, and how it
// is fixed; at a service of a hair patch we did not supply, that patch's own details in the product's place.

import {
  COLOURS,
  DENSITIES,
  GREY_PERCENT,
  greyBox,
  MEASUREMENTS,
  typedFigures,
  type FitForm,
  type Measurement,
} from "@maneman/web-kit/hair-profile";
import { useId, type ReactNode } from "react";
import { profile as copy } from "../content.ts";
import { Chips, choosing, Figure, optionsOf, type Option } from "./ProfileFields.tsx";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./profile.module.css";
import shared from "./steps.module.css";

/** The base's figures, as a size reads: length by width. */
export const BASE: readonly Measurement[] = ["base_length_in", "base_width_in"];

// Read as the step is drawn, so each label is in the language now.
const colourOptions = () => COLOURS.map((id) => ({ id, label: copy.colours[id] }));
const densityOptions = () => DENSITIES.map((id) => ({ id, label: copy.densities[id] }));

/** The base's figures, typed off the tape. */
function BaseFields({ form, onChange }: { form: FitForm; onChange: (form: FitForm) => void }) {
  const typed = typedFigures(form.figures);
  const baseId = useId();
  const howId = useId();
  return (
    <section className={shared.field} aria-labelledby={baseId}>
      <h2 className={typeLook("secondary", classes(strong, shared.fieldTitle))} id={baseId}>
        {copy.sections.base}
      </h2>
      <p className={typeLook("secondary", styles.how)} id={howId}>
        {copy.sections.baseHow}
      </p>
      <div className={styles.figures}>
        {BASE.map((key) => (
          <Figure
            key={key}
            describedBy={howId}
            label={copy.measurements[key]}
            value={form.figures[key]}
            invalid={typed[key] === "invalid"}
            hint={copy.range(MEASUREMENTS[key].min, MEASUREMENTS[key].max)}
            onChange={(text) => {
              onChange({ ...form, figures: { ...form.figures, [key]: text } });
            }}
          />
        ))}
      </div>
    </section>
  );
}

/** The second page: the base, the colour and style the hair patch is matched to, and how it is fixed. */
export function MatchFields({
  form,
  products,
  patch,
  onChange,
}: {
  form: FitForm;
  products: readonly Option<string>[];
  /** Their own hair patch's answers, in the product's place at a service of it. */
  patch: ReactNode;
  onChange: (form: FitForm) => void;
}) {
  const { choose, chosen } = choosing(form, onChange);
  const onGrey = (text: string) => {
    onChange({ ...form, figures: { ...form.figures, grey_percent: text } });
  };
  return (
    <>
      <BaseFields form={form} onChange={onChange} />
      <Chips
        title={copy.sections.colour}
        options={colourOptions()}
        isChosen={chosen("colour")}
        onChoose={choose("colour")}
      />
      <div className={shared.field}>
        <Figure
          label={copy.sections.grey}
          value={form.figures.grey_percent}
          invalid={typedFigures(form.figures).grey_percent === "invalid"}
          hint={copy.greyRange(GREY_PERCENT.min, GREY_PERCENT.max)}
          own={greyBox(form.figures.grey_percent, onGrey)}
          onChange={onGrey}
        />
      </div>
      <Chips
        title={copy.sections.density}
        options={densityOptions()}
        isChosen={chosen("density_percent")}
        onChoose={choose("density_percent")}
      />
      {patch}
      {patch === null && products.length > 0 && (
        <Chips
          title={copy.sections.product}
          options={products}
          isChosen={chosen("product")}
          onChoose={choose("product")}
        />
      )}
      <Chips
        title={copy.sections.attachment}
        options={optionsOf(copy.attachments)}
        isChosen={chosen("attachment")}
        onChoose={choose("attachment")}
      />
    </>
  );
}
