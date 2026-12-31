// The hair system step scan-first (docs/decisions/0270-the-design-checks-api-side.md), as the prototype draws it: what
// is expected, the product with its spec and the piece it replaces; the scanner, with "Type the code" and "Can't fit
// today" beneath it, until a label reads; then the piece confirmed, against the profile and the kit. The base, the lot
// and the piece that came off are the label's and the card's, so the screen asks for the scan alone.

import { Card } from "@maneman/ui/Card";
import { Button } from "@maneman/ui/Button";
import { DescriptionList, Fact } from "@maneman/ui/DescriptionList";
import { Field, TextInput } from "@maneman/ui/Field";
import { QrCamera } from "@maneman/ui/QrCamera";
import { StepMark } from "@maneman/ui/StepMark";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { fullDate } from "@maneman/web-kit/dates";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Job } from "../api.ts";
import { job as jobCopy, profile as profileCopy, steps } from "../content.ts";
import frame from "../frame/frame.module.css";
import { sayKnown } from "../lang/index.ts";
import { paidFor, profileNamesAnother } from "../lib/paid-for.ts";
import { useOutbox } from "../lib/useOutbox.ts";
import { asLabel, isLabel } from "./label.ts";
import type { Looked } from "./PieceFields.tsx";
import { cameOff, cameOffEarly, given, type Choice, type PieceForm } from "./piece-form.ts";
import { CameOffEarly } from "./CameOffEarly.tsx";
import { typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./piece-scan.module.css";

const copy = steps.piece;

type Fit = NonNullable<Job["profile"]>["fit"];
type MatchFit = Pick<Fit, "base_width_in" | "base_length_in" | "colour" | "grey_percent" | "density_percent">;

/** The spec a hair system is made to: "10 × 8 in · #1B · 20% grey · 120% density", each part only where it is known. */
function specOf(fit: MatchFit): string {
  const rows = profileCopy.card;
  return [
    fit.base_width_in === null || fit.base_length_in === null ? null : rows.size(fit.base_length_in, fit.base_width_in),
    fit.colour === null ? null : rows.shade(profileCopy.colours[fit.colour], fit.grey_percent),
    fit.density_percent === null ? null : copy.density(fit.density_percent),
  ]
    .filter((part) => part !== null)
    .join(" · ");
}

/** The product fitted, by name: chosen on a one visit, paid for on a first fit, the profile's on a replacement. */
function productName(job: Job, choice: Choice): string | null {
  if (job.one_visit) return job.products.find((product) => product.tier === choice)?.name ?? null;
  if (job.type === "replacement") return job.profile?.fit.product_name ?? paidFor(job);
  return paidFor(job) ?? job.profile?.fit.product_name ?? null;
}

/** The first row's key: what the client chose, the new piece a replacement fits, or what a first fit was sold as. */
function productKey(job: Job): string {
  if (job.one_visit) return copy.expected.chosen;
  if (job.type === "replacement") return copy.expected.newPiece;
  return job.badge === "at_visit" ? jobCopy.piece.rows.bookedAs : jobCopy.piece.rows.paidFor;
}

/**
 * What is expected: the product, the spec it is made to, and on a replacement the piece it replaces, with why it came
 * off where that was before it was due. Headed to scan the piece, or to pick it where it has no label; the heading
 * takes the focus as one turns to the other, since the button tapped is gone.
 */
export function Expected(props: {
  job: Job;
  form: Pick<PieceForm, "noLabel" | "choice" | "failure">;
  fit: MatchFit | null;
  onFailure: (reason: string | null) => void;
}) {
  const { job, fit } = props;
  const { noLabel, choice, failure } = props.form;
  const product = productName(job, choice);
  const spec = fit === null ? "" : specOf(fit);
  const old = cameOff(job);
  const inProfile = profileNamesAnother(job);
  const heading = useRef<HTMLHeadingElement>(null);
  const headedFor = useRef(noLabel);
  useEffect(() => {
    if (headedFor.current === noLabel) return;
    headedFor.current = noLabel;
    heading.current?.focus();
  }, [noLabel]);
  return (
    <>
      <h2 className={typeLook("section", styles.title)} ref={heading} tabIndex={-1}>
        {noLabel ? copy.pickTitle : copy.scanTitle}
      </h2>
      <DescriptionList>
        {product !== null && <Fact term={productKey(job)} details={sayKnown(product)} />}
        {spec !== "" && <Fact term={copy.expected.spec} details={spec} />}
        {old !== null && (
          <Fact
            term={copy.expected.replacing}
            details={copy.listed(old.piece_code, old.fitted_at === null ? null : fullDate(old.fitted_at))}
          />
        )}
      </DescriptionList>
      {cameOffEarly(job) && <CameOffEarly reasons={job.failure_reasons} picked={failure} onPick={props.onFailure} />}
      {inProfile !== null && (
        <p className={typeLook("secondary", styles.warn)} role="alert">
          {jobCopy.piece.mismatch(inProfile)}
        </p>
      )}
    </>
  );
}

/** What the label's check found, beneath the scanner: nothing, another client's piece, or no answer. */
function LookedNote({ looked, id }: { looked: Looked; id: string }) {
  const { lost } = useOutbox();
  const offline = lost ? copy.offlineUnsaved : copy.offline;
  if (looked.state === "unknown" || looked.state === "offline") {
    return (
      <p className={typeLook("secondary", styles.note)} role="status" id={id}>
        {looked.state === "unknown" ? copy.unknown : offline}
      </p>
    );
  }
  if (looked.state !== "found" || looked.found.belongs_to_this_job) return null;
  return (
    <p className={typeLook("secondary", styles.warn)} role="alert" id={id}>
      {copy.notThisClient}
    </p>
  );
}

/** Whether a code read or typed is no label. */
const isMisread = (code: string) => given(code) && !isLabel(code);

/** The code typed, checked as it reads. `refusal` marks it as refused, by the lines that say why. */
function TypedCode(props: { code: string; refusal?: string; isAsked: boolean; onCode: (code: string) => void }) {
  const malformed = isMisread(props.code);
  return (
    <Field label={copy.typedLabel} error={malformed ? copy.malformed : props.refusal && ""}>
      {(control) => (
        <TextInput
          {...control}
          aria-describedby={control["aria-describedby"] ?? props.refusal}
          value={props.code}
          placeholder={copy.placeholder}
          autoCapitalize="characters"
          // Asked for, it takes the keyboard, which brings it into view above the foot.
          autoFocus={props.isAsked}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            props.onCode(asLabel(event.target.value));
          }}
        />
      )}
    </Field>
  );
}

interface Answers {
  readonly looked: Looked;
  readonly looking: boolean;
  /** What the label warns of (piece-form's labelWarning); null for nothing. */
  readonly warning: string | null;
  readonly onLook: () => void;
}

/** What the check of a code says of it, and what it warns of. */
function Answered(props: Answers & { readonly id: string }) {
  return (
    <>
      {/* A label read or typed with no signal is checked again from here, whether it was scanned or typed. */}
      {props.looked.state === "offline" && (
        <Button className={styles.again} variant="secondary" size="control" busy={props.looking} onClick={props.onLook}>
          {copy.checkAgain}
        </Button>
      )}
      {props.warning !== null && (
        <p className={typeLook("secondary", styles.warn)} role="alert" id={props.id}>
          {props.warning}
        </p>
      )}
      {props.looking ? (
        <p className={typeLook("secondary", styles.note)} role="status" id={`${props.id}-found`}>
          {copy.checking}
        </p>
      ) : (
        <LookedNote looked={props.looked} id={`${props.id}-found`} />
      )}
    </>
  );
}

/**
 * The end of what is said of a code, brought into view each time that changes: the foot may cover it. The keyboard
 * stays where it is.
 */
function useEndInView(isFollowed: boolean, said: Omit<Answers, "onLook"> & { readonly code: string }) {
  const end = useRef<HTMLDivElement>(null);
  const { code, looking, warning } = said;
  const { state } = said.looked;
  const says = isMisread(code) || warning !== null || (state !== "none" && !looking);
  useEffect(() => {
    if (isFollowed && says) end.current?.scrollIntoView({ block: "nearest" });
  }, [isFollowed, says, code, state, looking, warning]);
  return end;
}

/**
 * The scanner, live in the step, a label read going in as typed; "Type the code" and "Can't fit today" beneath it; and
 * the code typed, what the check says of it, and what it warns of.
 */
export function Scanner(props: {
  code: string;
  looked: Looked;
  looking: boolean;
  /** What the label warns of (piece-form's labelWarning); null for nothing. */
  warning: string | null;
  /** Whether what is said of the code is brought into view: once one is read, typed or checked again on this step. */
  isFollowed: boolean;
  /** A press found no label that may be fitted. */
  isMissed: boolean;
  cannotFit: ReactNode;
  onCode: (code: string) => void;
  onLook: () => void;
  /** The piece has no label to read; left out where the kit holds no hair system to pick in its place. */
  onNoLabel?: (() => void) | undefined;
}) {
  const [typing, setTyping] = useState(given(props.code));
  const [isAsked, setAsked] = useState(false);
  // Each read opens the camera afresh, so a label the check refuses can be followed by another.
  const [round, setRound] = useState(0);
  // A code that is no label, read or typed, shows in its box with what is wrong with it.
  const misread = isMisread(props.code);
  const typed = typing || misread;
  const box = useRef<HTMLDivElement>(null);
  const end = useEndInView(props.isFollowed, props);
  const id = useId();
  const why = `${id}-point ${id} ${id}-found`;
  // What a press marks and goes to: the code's box, or Type the code while that is closed. Every line said tells it.
  const marked = props.isMissed && (typed ? "box" : "type");
  return (
    <div className={styles.scanner} ref={box}>
      <QrCamera
        key={round}
        words={copy.camera}
        aim={copy.pointAt}
        // The label in hand, held up again, is no new read: the camera reads on, and nothing is checked twice.
        takes={(text) => asLabel(text) !== props.code}
        onRead={(text) => {
          setRound(round + 1);
          props.onCode(asLabel(text));
        }}
      />
      {props.isMissed && !given(props.code) && <VisuallyHidden id={`${id}-point`}>{copy.pointAt}</VisuallyHidden>}
      <div
        className={classes(frame.boxes, styles.links)}
        data-missing={marked === "type" ? "" : undefined}
        aria-describedby={why}
      >
        <Button
          aria-describedby={why}
          variant="secondary"
          size="control"
          aria-expanded={typed}
          onClick={() => {
            // Open for a code misread, it is asked for all the same: it takes the keyboard rather than closing.
            const opens = misread || !typing;
            setAsked(opens);
            setTyping(opens);
            if (opens) box.current?.querySelector("input")?.focus();
          }}
        >
          {copy.typeCode}
        </Button>
        {props.onNoLabel !== undefined && (
          <Button variant="secondary" size="control" onClick={props.onNoLabel}>
            {copy.noLabel}
          </Button>
        )}
        {props.cannotFit}
      </div>
      {typed && (
        <TypedCode
          code={props.code}
          refusal={marked === "box" ? why : undefined}
          isAsked={isAsked}
          onCode={(code) => {
            // Emptied by hand, the box stays.
            setTyping(true);
            props.onCode(code);
          }}
        />
      )}
      <Answered {...props} id={id} />
      <div className={styles.end} ref={end} />
    </div>
  );
}

/**
 * A piece with no label to read: the hair system picked from the kit, listed beneath, is what is fitted, and the label
 * is made for it; Scan the label instead to read one after all.
 */
export function NoLabel(props: { readonly cannotFit: ReactNode; readonly onScan: () => void }) {
  return (
    <div className={styles.scanner}>
      <div className={classes(frame.boxes, styles.links)}>
        <Button variant="secondary" size="control" onClick={props.onScan}>
          {copy.scanInstead}
        </Button>
        {props.cannotFit}
      </div>
    </div>
  );
}

/**
 * The piece read: its label, what it is, whether it is made to the client's profile and how many of it the kit keeps
 * after it; Rescan to read another. `matches` null where nothing tells, a piece from elsewhere or no profile; `left`
 * null for a piece from outside the kit.
 */
export function Confirmed(props: {
  code: string;
  line: string;
  matches: boolean | null;
  left: number | null;
  onRescan: () => void;
}) {
  return (
    <Card as="section" labelledBy="piece-read">
      <div className={styles.read}>
        <StepMark state="done" />
        <div>
          <p className={typeLook("card", styles.code)} id="piece-read">
            {props.code}
          </p>
          {props.line !== "" && <p className={typeLook("secondary", styles.line)}>{keptWhole(props.line)}</p>}
        </div>
      </div>
      <DescriptionList>
        {props.matches !== null && (
          <Fact
            term={copy.confirmed.profile}
            details={
              props.matches ? (
                <span className={styles.match}>{copy.confirmed.match}</span>
              ) : (
                <span className={styles.mismatch}>{copy.otherThanFitted}</span>
              )
            }
          />
        )}
        {props.left !== null && <Fact term={copy.confirmed.kit} details={copy.confirmed.left(props.left)} />}
      </DescriptionList>
      <div className={styles.rescan}>
        <Button variant="secondary" size="small" inRow onClick={props.onRescan}>
          {copy.confirmed.rescan}
        </Button>
      </div>
    </Card>
  );
}

/**
 * The confirmed piece's line: the kit's hair system read, by its name; else what was expected, the product in Hindi
 * where a catalog holds its name, and the spec.
 */
export function lineOf(
  job: Job,
  read: { readonly choice: Choice; readonly stock: string | null; readonly fit: MatchFit | null },
): string {
  const name = job.kit_hair_systems.find((each) => each.code === read.stock)?.name;
  if (name !== undefined) return name;
  const product = productName(job, read.choice);
  const spec = read.fit === null ? "" : specOf(read.fit);
  return [product === null ? null : sayKnown(product), spec === "" ? null : spec]
    .filter((part) => part !== null)
    .join(" · ");
}
