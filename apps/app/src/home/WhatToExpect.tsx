// What to expect at a visit still to come, its steps in order, on a card beneath the visit's own.

import { Card } from "@maneman/ui/Card";
import { NumberedSteps } from "@maneman/ui/NumberedSteps";
import { typeLook } from "@maneman/ui/type";
import type { Me } from "../api.ts";
import { home } from "../content.ts";
import styles from "./home.module.css";

/** At a one visit: paid by a link once fitted, or in the app before the fit (ADR 0358). */
export const oneVisitExpected = (me: Me): readonly string[] =>
  me.booking.pay_before_fit ? home.oneVisit.expectInApp : home.oneVisit.expect;

export function WhatToExpect({ label, steps }: { label: string; steps: readonly string[] }) {
  return (
    <Card as="section" labelledBy="expect">
      <h2 className={typeLook("card", styles.label)} id="expect">
        {label}
      </h2>
      <NumberedSteps className={styles.steps} steps={steps} />
    </Card>
  );
}
