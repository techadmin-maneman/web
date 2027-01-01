// The address form, with the building search (docs/decisions/0054-address-capture.md): "Your address" (./AddressSheet.tsx)
// holds it, from Profile and from a booking's review, and the booking sheet asks for it before any slot when the client
// has given none (docs/decisions/0079-an-address-before-a-slot.md). What holds it draws its button. The fields an address
// cannot do without say they are required, and one left out is marked, named by the
// error, and given the focus. The API refuses a pincode we do not come to, which offers the waitlist, and a move to
// another city while a visit is booked, which offers a message to ops.

import { AddressFields } from "@maneman/ui/AddressFields";
import { ButtonLink } from "@maneman/ui/Button";
import { Refusal } from "@maneman/ui/Refusal";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { given, missingParts, type AddressPart } from "@maneman/web-kit/address";
import { useState, type ReactNode } from "react";
import { pressedBy, type Address } from "../api.ts";
import { BOOKING_URL, messages, profile } from "../content.ts";
import { WhatsAppButton } from "../lib/WhatsAppButton.tsx";
import { whatsappWith } from "../lib/whatsapp.ts";
import { BuildingSearch } from "./BuildingSearch.tsx";
import { saveAddress, whyNotSaved } from "./save-address.ts";
import styles from "./address-form.module.css";

/**
 * The draft with a building chosen from the search, or typed over one. An empty ID means the client typed over the
 * choice: the building stands as words, and the address saves without a pin. A chosen building's area replaces the
 * one typed, which may be the old address's: the building is where the pin is.
 */
function withBuilding(
  draft: Address,
  { placeId, building, area }: { placeId: string; building: string; area: string | null },
): Address {
  return {
    ...draft,
    building: building === "" ? null : building,
    locality: area ?? draft.locality,
    place_id: placeId === "" ? null : placeId,
  };
}

const EMPTY: Address = {
  line1: "",
  line2: null,
  locality: "",
  city: "",
  pincode: "",
  access_notes: null,
  building: null,
  flat: null,
  floor: null,
  tower: null,
  landmark: null,
  place_id: null,
};

const ERROR_ID = "address-error";
const FORM_ID = "address-form";

const ADDRESS_WORDS = {
  labels: { ...profile.form, access_notes: profile.form.accessNotes },
  hints: { access_notes: profile.form.accessHint },
};

/** The site's /book, where a pincode we do not come to joins the waitlist. */
const WAITLIST_URL = BOOKING_URL[import.meta.env.MM_ENV];

interface Problem {
  readonly said: string;
  /** The API's code, which can offer a way on. */
  readonly why: string;
}

/** Why the address was not saved, and the way on where there is one. */
function WhyNot({ said, why }: Problem) {
  const copy = profile.form;
  return (
    <div id={ERROR_ID}>
      <Refusal said={said}>
        {why === "not_served" && (
          <ButtonLink variant="secondary" size="control" className={styles.wayOn} href={WAITLIST_URL}>
            {copy.waitlist}
          </ButtonLink>
        )}
        {why === "visit_booked" && (
          <WhatsAppButton className={styles.wayOn} href={whatsappWith(messages.moveCity)}>
            {copy.message}
          </WhatsAppButton>
        )}
      </Refusal>
    </div>
  );
}

/** The form's parts, for what holds it to place: its fields, a form of that `id`, and why it was not saved. */
export function useAddressForm({
  address,
  onSaved,
  onUnanswered,
}: {
  /** The address to change; null for a client who has given none. */
  readonly address: Address | null;
  readonly onSaved: (saved: Address) => void;
  /** One was sent and no answer came: from now on it may be stored, whatever is read. */
  readonly onUnanswered?: () => void;
}) {
  const [editing, setEditing] = useState<Address>(address ?? EMPTY);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [invalid, setInvalid] = useState<readonly AddressPart[]>([]);
  // One token for the whole search, made when the form opens: it is what puts
  // Google's autocomplete on the free per-session price rather than per
  // keystroke.
  const [sessionToken] = useState(() => crypto.randomUUID());
  // One save per intent: a second sends the same session token again, and Google bills a second
  // Place Details resolution against a session that was meant to close once.
  const [busy, once] = useOneAtATime();

  const send = (chosenDraft: Address) =>
    once(async () => {
      // A building chosen from the search is the address's first line, so the
      // "Building, society or street" field is not shown and not asked for twice.
      const draft: Address = given(chosenDraft.building)
        ? { ...chosenDraft, line1: chosenDraft.building }
        : chosenDraft;
      const left = missingParts(draft);
      setInvalid(left);
      if (left.length > 0) {
        setProblem({ said: profile.form.invalid, why: "" });
        document.getElementById(`address-${left[0] ?? ""}`)?.focus();
        return;
      }
      setProblem(null);
      const isTheirs = pressedBy();
      if (!isTheirs()) return;
      const end = await saveAddress(draft, sessionToken);
      // Another is signed in by now: what came of it, and its Undo, are not theirs to be told.
      if (!isTheirs()) return;
      if (!end.isAnswered) onUnanswered?.();
      if (end.saved !== null) {
        onSaved(end.saved);
        return;
      }
      setProblem({ said: whyNotSaved(end.why, draft), why: end.why });
      if (end.why !== "not_served") return;
      setInvalid(["pincode"]);
      document.getElementById("address-pincode")?.focus();
    });

  const fields: ReactNode = (
    <form
      id={FORM_ID}
      className={styles.form}
      noValidate
      aria-busy={busy}
      onSubmit={(event) => {
        event.preventDefault();
        void send(editing);
      }}
    >
      <BuildingSearch
        value={editing.building ?? ""}
        sessionToken={sessionToken}
        pincode={editing.pincode}
        onChoose={(chosen) => {
          setEditing((draft) => withBuilding(draft, chosen));
        }}
        onClear={() => {
          setEditing((draft) => ({ ...draft, place_id: null }));
        }}
      />
      {/* A building chosen from the search is line one, so line one is asked only where none was. */}
      <AddressFields
        idPrefix="address"
        valueOf={(part) => editing[part] ?? ""}
        without={given(editing.building) ? ["line1"] : []}
        marked={invalid}
        describedBy={ERROR_ID}
        onChange={(part, value) => {
          setEditing((draft) => ({ ...draft, [part]: value }));
        }}
        words={ADDRESS_WORDS}
        fieldClassName={styles.formField}
      />
    </form>
  );
  return { id: FORM_ID, fields, problem: problem === null ? null : <WhyNot {...problem} />, busy };
}
