// The client's photographs, locked, then open. Opening logs the view first, one entry for the whole opening, and
// nothing is fetched unless that is written (docs/decisions/0031-access-and-audit.md); beside them is who opened them
// before. The newest visits come first, earlier ones when asked for, then their try-ons.

import { ACTION_ICONS, VERBS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Photo } from "@maneman/ui/Photo";
import { dayTime, plainDate } from "@maneman/web-kit/plain-date";
import { errorText } from "@maneman/web-kit/refusal";
import { Button } from "@maneman/ui/Button";
import { clockOf } from "@maneman/web-kit/dates";
import { useCallback, useEffect, useRef, useState } from "react";
import { type ClientTryOn, type Photo as Taken, type PhotoView, type PhotoVisit } from "../api.ts";
import { clients } from "../content.ts";
import { whoWords } from "../lib/who.ts";
import { PanelLoading } from "@maneman/ui/States";
import { typeLook } from "@maneman/ui/type";
import styles from "./clients.module.css";
import { firstNameOf } from "@rules/lib/names.ts";
import { RefusedPress } from "@maneman/ui/Refusal";
import { clientsApi } from "./clients-api.ts";
import { type ShownTryOn, TryOns } from "./TryOns.tsx";

const copy = clients.photos;
const PHASES = ["before", "after"] as const;
/** How many visits' photographs one press fetches. */
const VISITS_AT_ONCE = 2;

/** One photograph, once its bytes have been asked for: the image, or why it did not come. */
interface Shown {
  readonly photo: Taken;
  readonly url: string | null;
  readonly code: string | null;
}

interface Visit {
  readonly visit: PhotoVisit;
  readonly shown: readonly Shown[];
}

type State =
  | { readonly step: "locked" }
  | { readonly step: "opening" }
  | { readonly step: "none" }
  | { readonly step: "failed"; readonly code: string }
  | {
      readonly step: "open";
      readonly view: PhotoView;
      readonly shown: readonly Visit[];
      readonly waiting: readonly PhotoVisit[];
      readonly tryOns: readonly ClientTryOn[];
      /** Their images, which the visits' photographs do not wait for; null until they are here. */
      readonly tried: readonly ShownTryOn[] | null;
      readonly fetching: boolean;
    };

/**
 * The client's photographs as the page holds them: the opening, the visits
 * shown so far, those still to fetch, and their try-ons. Every image is an object URL, let go
 * when the page is.
 */
export function usePhotos(clientId: string) {
  const [state, setState] = useState<State>({ step: "locked" });
  const urls = useRef<string[]>([]);
  // The opening that stands: what one before it was still fetching is let go.
  const opening = useRef(0);
  const letGo = useCallback(() => {
    for (const url of urls.current) URL.revokeObjectURL(url);
    urls.current = [];
  }, []);
  useEffect(() => letGo, [letGo]);

  /** Closed as they were found, to be opened afresh: a record merged into theirs brings its own. */
  const lock = useCallback(() => {
    opening.current += 1;
    letGo();
    setState({ step: "locked" });
  }, [letGo]);

  /** An image kept by its object URL once its bytes are here, or why they did not come. */
  const held = useCallback((image: Awaited<ReturnType<typeof clientsApi.clientPhoto>>) => {
    if (!image.ok) return { url: null, code: image.code };
    const url = URL.createObjectURL(image.body);
    urls.current.push(url);
    return { url, code: null };
  }, []);

  const fetchVisit = useCallback(
    async (visit: PhotoVisit): Promise<Visit> => ({
      visit,
      shown: await Promise.all(
        visit.photos.map(async (photo) => ({ photo, ...held(await clientsApi.clientPhoto(clientId, photo.id)) })),
      ),
    }),
    [clientId, held],
  );

  const fetchTryOn = useCallback(
    async (tryOn: ClientTryOn): Promise<ShownTryOn> => {
      const image = async (which: "photo" | "look") =>
        tryOn[which] ? held(await clientsApi.tryOnImage(clientId, tryOn.id, which)) : null;
      const [photo, look] = await Promise.all([image("photo"), image("look")]);
      return { tryOn, photo, look };
    },
    [clientId, held],
  );

  const opened = useCallback(async (): Promise<State> => {
    const listing = await clientsApi.clientPhotos(clientId);
    if (!listing.ok) return { step: "failed", code: listing.code };
    // With nothing to show there is nothing to open, and nothing is logged.
    const { visits, try_ons: tryOns } = listing.body;
    if (visits.length === 0 && tryOns.length === 0) return { step: "none" };
    // Logged before a single image is asked for; a view that could not be logged shows nothing.
    const view = await clientsApi.openPhotos(clientId);
    if (!view.ok) return { step: "failed", code: view.code };
    const shown = await Promise.all(visits.slice(0, VISITS_AT_ONCE).map(fetchVisit));
    const waiting = visits.slice(VISITS_AT_ONCE);
    return { step: "open", view: view.body, shown, waiting, tryOns, tried: null, fetching: false };
  }, [clientId, fetchVisit]);

  const open = useCallback(async () => {
    opening.current += 1;
    const mine = opening.current;
    setState({ step: "opening" });
    const next = await opened();
    if (mine !== opening.current) return;
    setState(next);
    if (next.step !== "open" || next.tryOns.length === 0) return;
    const tried = await Promise.all(next.tryOns.map(fetchTryOn));
    if (mine === opening.current) setState((was) => (was.step === "open" ? { ...was, tried } : was));
  }, [opened, fetchTryOn]);

  const more = useCallback(async () => {
    if (state.step !== "open") return;
    const mine = opening.current;
    setState((was) => (was.step === "open" ? { ...was, fetching: true } : was));
    const next = await Promise.all(state.waiting.slice(0, VISITS_AT_ONCE).map(fetchVisit));
    if (mine !== opening.current) return;
    const waiting = state.waiting.slice(VISITS_AT_ONCE);
    setState((was) =>
      was.step === "open" ? { ...was, shown: [...was.shown, ...next], waiting, fetching: false } : was,
    );
  }, [state, fetchVisit]);

  return { state, open, more, lock } as const;
}

function captionOf(visit: PhotoVisit): string {
  const type = visit.type === null ? null : copy.types[visit.type];
  return copy.caption(plainDate(visit.date), type, visit.technician?.name ?? null);
}

/** Why a row's photographs did not come, each reason once: the room of one is too small for its words. */
function Unseen({ shown }: { shown: readonly Shown[] }) {
  const codes = shown.flatMap((each) => (each.url === null ? [each.code ?? "unknown"] : []));
  const reasons = new Set(codes.map((code) => errorText(copy.errors, { code })));
  return reasons.size === 0 ? null : (
    <div role="alert">
      {[...reasons].map((reason) => (
        <p key={reason} className={typeLook("body", styles.unseen)}>
          {reason}
        </p>
      ))}
    </div>
  );
}

function VisitPhotos({ visit, shown }: Visit) {
  return (
    <div className={styles.visit}>
      {PHASES.map((phase) => {
        const ofPhase = shown.filter((each) => each.photo.phase === phase);
        if (ofPhase.length === 0) return null;
        return (
          <div key={phase}>
            <p className={typeLook("body", styles.phase)}>{copy.phases[phase]}</p>
            <div className={styles.grid}>
              {ofPhase.map((each) => (
                <Photo
                  key={each.photo.id}
                  src={each.url}
                  failed={each.url === null}
                  alt={copy.alt(copy.angles[each.photo.angle], copy.phases[phase], plainDate(visit.date))}
                  shape="3/4"
                  small
                />
              ))}
            </div>
            <Unseen shown={ofPhase} />
          </div>
        );
      })}
      <p className={typeLook("body", styles.caption)}>{captionOf(visit)}</p>
    </div>
  );
}

/** The log the locked state promises: who opened these before this opening, and when. */
function Before({ view }: { view: PhotoView }) {
  return (
    <section className={styles.before} aria-labelledby="photos-before">
      <h4 className={typeLook("body", styles.phase)} id="photos-before">
        {copy.before}
      </h4>
      {view.before.length === 0 ? (
        <p className={typeLook("body", styles.caption)}>{copy.neverBefore}</p>
      ) : (
        <ul className={styles.beforeList}>
          {view.before.map((each) => (
            <li className={typeLook("body", styles.caption)} key={each.at}>
              {copy.beforeRow(whoWords(each.by), dayTime(each.at))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The earlier visits, fetched a few at a time, while any are left. */
function Earlier({ waiting, fetching, onMore }: { waiting: number; fetching: boolean; onMore: () => void }) {
  if (waiting === 0) return null;
  if (fetching) return <PanelLoading shape="card" />;
  return (
    <Button icon={VERBS.showMore} variant="secondary" size="small" className={styles.secondary} onClick={onMore}>
      {copy.earlier(Math.min(waiting, VISITS_AT_ONCE))}
    </Button>
  );
}

export function Photos({ photos, name }: { photos: ReturnType<typeof usePhotos>; name: string }) {
  const { state, open, more } = photos;

  if (state.step === "none") {
    return (
      <section className={styles.photos} aria-label={copy.title(name)}>
        <EmptyState look="panel" icon={ACTION_ICONS.camera} line={copy.empty} />
      </section>
    );
  }

  if (state.step === "open") {
    return (
      <section className={styles.photos} aria-label={copy.title(name)}>
        <p className={typeLook("body", styles.eyebrow)}>{copy.opened(clockOf(state.view.logged_at))}</p>
        {state.shown.map((each) => (
          <VisitPhotos key={each.visit.visit_id} visit={each.visit} shown={each.shown} />
        ))}
        <Earlier waiting={state.waiting.length} fetching={state.fetching} onMore={() => void more()} />
        {state.tryOns.length > 0 && <TryOns shown={state.tried} beneath={state.shown.length > 0} />}
        <Before view={state.view} />
      </section>
    );
  }

  return (
    <section className={styles.photos} aria-label={copy.title(name)}>
      <p className={typeLook("body", styles.eyebrow)}>{copy.locked}</p>
      <h3 className={typeLook("section", styles.photosTitle)}>{copy.title(name)}</h3>
      <p className={typeLook("body", styles.warning)}>{copy.warning(firstNameOf(name))}</p>
      {state.step === "opening" ? (
        <PanelLoading shape="card" />
      ) : (
        <Button variant="primary" size="small" className={styles.primary} onClick={() => void open()}>
          {copy.open}
        </Button>
      )}
      {state.step === "failed" && (
        <RefusedPress row={name} said={errorText(copy.errors, { code: state.code })} again={() => void open()} />
      )}
    </section>
  );
}
