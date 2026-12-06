import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { referral } from "../../content/referral.ts";
import { useSuggestions, type AddressSuggestion, type SearchAnswer } from "@maneman/ui/AddressSearch";
import { checkPincode, servedPlaces, type PincodeAnswer, type ServedPlace } from "../../lib/api.ts";
import { currentStep } from "./history.ts";
import { takeBroughtPincode } from "../../lib/brought-pincode.ts";
import { takeEarlyCheck } from "./page.ts";

/** What Check does with what is typed: say why not, check a pincode, or open the list of areas a name matches. */
type OnCheck =
  | { readonly kind: "say"; readonly words: string }
  | { readonly kind: "pincode"; readonly pincode: string }
  | { readonly kind: "list" };

/** Below this, a name opens no list (the shared search's shortest query). */
const SHORTEST_NAME = 3;

/**
 * Check on a name: the one pincode its areas are in, checked as if typed; the list again where they are in several, or
 * for a name too short to search, more of it asked for; and, where none matches or the areas could not be read, so.
 */
async function onCheckOf(
  typed: string,
  matching: (query: string) => Promise<readonly string[] | null>,
): Promise<OnCheck | null> {
  const problem = pincodeProblem(typed);
  if (problem === null) return null;
  if (problem !== referral.pincode.pickArea) return { kind: "say", words: problem };
  // A name too short to search could be anywhere: more of it is asked for before any pincode is taken from it.
  if (typed.trim().length < SHORTEST_NAME) return { kind: "say", words: referral.pincode.pickArea };
  const pincodes = await matching(typed);
  if (pincodes === null) return { kind: "say", words: referral.pincode.failed };
  if (pincodes.length === 0) return { kind: "say", words: referral.pincode.noArea };
  const [only] = pincodes;
  return pincodes.length === 1 && only !== undefined ? { kind: "pincode", pincode: only } : { kind: "list" };
}

/** How many neighbourhoods a typed name offers at most. */
const PLACES_SHOWN = 8;

/** What is wrong with the pincode typed, or null when it reads as one. */
function pincodeProblem(pincode: string): string | null {
  if (pincode === "") return referral.pincode.empty;
  if (/[^\d\s]/.test(pincode)) return referral.pincode.pickArea;
  if (!/^[1-8]\d{5}$/.test(pincode)) return referral.pincode.invalid;
  return null;
}

/** The served neighbourhoods a name typed in the box matches (ADR 0347), those it starts first, and the choosing of one. */
function usePlaces(onChosen: (pincode: string) => void) {
  // Asked for once, at the first name typed; asked again after a failure, at the next.
  const places = useRef<Promise<readonly ServedPlace[] | null> | null>(null);

  /** Every served area a name matches, those it starts first; null where the areas could not be read. */
  async function placesNamed(query: string): Promise<readonly ServedPlace[] | null> {
    places.current ??= servedPlaces().then((answer) => (answer.ok ? answer.body.places : null));
    const known = await places.current;
    if (known === null) {
      places.current = null;
      return null;
    }
    const wanted = query.toLowerCase();
    const named = known.filter((place) => place.name.toLowerCase().includes(wanted));
    const first = (place: ServedPlace) => (place.name.toLowerCase().startsWith(wanted) ? 0 : 1);
    return [...named].sort((a, b) => first(a) - first(b) || a.name.localeCompare(b.name));
  }

  async function searchPlaces(query: string): Promise<SearchAnswer> {
    // Digits are a pincode, checked as one.
    if (/^\d+$/.test(query)) return { ok: true, suggestions: [] };
    const found = await placesNamed(query);
    if (found === null) return { ok: false };
    return {
      ok: true,
      suggestions: found.slice(0, PLACES_SHOWN).map((place) => ({
        place_id: `${place.pincode}-${place.name}`,
        primary: place.name,
        secondary: place.pincode,
      })),
    };
  }

  const found = useSuggestions(searchPlaces, (chosen: AddressSuggestion) => {
    onChosen(chosen.secondary);
  });
  /**
   * The pincodes every served area a name matches is in, those beyond the list's eight too, asked as Check is pressed;
   * null where the areas could not be read.
   */
  const matching = async (query: string): Promise<readonly string[] | null> => {
    const named = await placesNamed(query.trim());
    return named === null ? null : [...new Set(named.map((place) => place.pincode))];
  };
  return { ...found, matching };
}

/** A Check sent as a tap sends it: the form's submit, as an event, since Safari before 16 has no requestSubmit. */
function submitOf(field: HTMLInputElement | null): void {
  field?.form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

/**
 * What the box holds as the island wakes, which it does once the page is idle: digits typed before then are kept rather
 * than cleared, and with nothing typed a society's link brings its pincode (../../lib/brought-pincode.ts). A Check
 * tapped before then is answered once the field holds those digits; both run before the first paint, so the button the
 * page showed as checking never reads Check again in between. The link's pincode is checked once its field is drawn:
 * on /book, once the WhatsApp code opens it (`checkBrought`). `toCheck` checks the pincode of a neighbourhood chosen
 * from the list.
 */
function useWaking(field: { readonly current: HTMLInputElement | null }, setPincode: (pincode: string) => void) {
  const [checkedEarly, setCheckedEarly] = useState(false);
  const brought = useRef(false);

  useLayoutEffect(() => {
    const typed = field.current?.value.replace(/\D/g, "").slice(0, 6) ?? "";
    const fromLink = takeBroughtPincode() ?? "";
    if (typed !== "") setPincode(typed);
    else if (pincodeProblem(fromLink) === null) {
      setPincode(fromLink);
      brought.current = true;
    }
    if (takeEarlyCheck()) setCheckedEarly(true);
  }, [field, setPincode]);

  // One function for the island's life, so an effect that runs it runs only when its own reasons change.
  const checkBrought = useCallback((): void => {
    if (!brought.current || field.current === null) return;
    brought.current = false;
    submitOf(field.current);
  }, [field]);
  useEffect(checkBrought);

  useLayoutEffect(() => {
    if (checkedEarly) submitOf(field.current);
  }, [checkedEarly, field]);

  // A neighbourhood chosen is checked once the box holds its pincode: by state, so a choice made within a frame of the
  // last letter is never checked as the name.
  const [chosen, setChosen] = useState(0);
  useEffect(() => {
    if (chosen > 0) submitOf(field.current);
  }, [chosen, field]);

  return {
    toCheck: (pincode: string) => {
      setPincode(pincode);
      setChosen((count) => count + 1);
    },
    checkBrought,
  };
}

/**
 * Change: from the form the answer opened, the browser's Back, which is then told the field is asked again
 * (`backForField`, once); before it, the field at once.
 */
function useChange(show: (next: PincodeAnswer | null) => void) {
  const forField = useRef(false);
  return {
    change: () => {
      if (currentStep() !== "form") {
        show(null);
        return;
      }
      forField.current = true;
      history.back();
    },
    backForField: (): boolean => {
      const wanted = forField.current;
      forField.current = false;
      return wanted;
    },
  };
}

/** The pincode check: the field, the API's answer, and where focus goes as the answer comes and goes. */
export function usePincode() {
  const [pincode, setPincode] = useState("");
  const [answer, setAnswer] = useState<PincodeAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const answerHeading = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLInputElement>(null);
  // Where focus goes once the pincode's answer has drawn, or gone again, or drawn on the next step.
  const focusNext = useRef<"answer" | "field" | null>(null);
  const [revealed, setRevealed] = useState(0);
  const { toCheck, checkBrought } = useWaking(field, setPincode);
  const changing = useChange(show);

  // The answer is read out by moving focus to it, and the page brings it, with the form beneath, into view.
  useEffect(() => {
    if (focusNext.current === "answer") {
      answerHeading.current?.focus({ preventScroll: true });
      // The page's own scroll-behavior is smooth, and instant for a visitor who asks for reduced motion.
      panel.current?.scrollIntoView({ block: "start" });
    }
    if (focusNext.current === "field") field.current?.focus();
    focusNext.current = null;
  }, [answer, revealed]);

  const placesFound = usePlaces(toCheck);

  /** Checks what is typed; the answer shown, or null where there is none. Where it leads is the page's (PincodePanel). */
  async function check(event: Event): Promise<PincodeAnswer | null> {
    event.preventDefault();
    if (checking) return null;
    placesFound.close();
    const onCheck = await onCheckOf(pincode, placesFound.matching);
    if (onCheck?.kind === "pincode") {
      toCheck(onCheck.pincode);
      return null;
    }
    if (onCheck !== null) {
      setError(onCheck.kind === "say" ? onCheck.words : null);
      setAnswer(null);
      if (onCheck.kind === "list") placesFound.searchAfterTyping(pincode);
      field.current?.focus();
      return null;
    }
    setChecking(true);
    setError(null);
    const found = await checkPincode(pincode);
    setChecking(false);
    if (!found.ok) {
      setError(referral.pincode.failed);
      return null;
    }
    show(found.body);
    return found.body;
  }

  /** An answer, with focus moved to it; or, for none, the field again. */
  function show(next: PincodeAnswer | null) {
    focusNext.current = next === null ? "field" : "answer";
    setAnswer(next);
  }

  /** The answer as the page moves on to the step it leads to, /book's Book: focus and the view go to it there. */
  function reveal() {
    focusNext.current = "answer";
    setRevealed((count) => count + 1);
  }

  return {
    pincode,
    setPincode,
    answer,
    setAnswer,
    error,
    checking,
    check,
    show,
    reveal,
    checkBrought,
    ...changing,
    panel,
    answerHeading,
    field,
    placesFound,
  };
}

export type PincodeCheck = ReturnType<typeof usePincode>;
