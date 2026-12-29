// The API's SOS of one technician, for a component test's fake: one open at a time, and the key of each hold it stands
// for, by the rules of src/domain/field/safety.ts. `isOlder` is an API from before holds had keys: it takes none, says
// none, and raises again at each that comes after "I'm safe".

import type { components } from "../../apps/tech/src/api-schema.ts";
import { olderApi } from "./contract-fetch.ts";

type OwnSos = components["schemas"]["TechnicianSos"];
type SafeSaid = components["schemas"]["TechnicianSafeSaid"];

export class FakeSos {
  isOlder = false;
  /** Every one there was, the newest last. */
  readonly all: OwnSos[] = [];
  private readonly newId: () => string;

  constructor(newId: () => string) {
    this.newId = newId;
  }

  get open(): OwnSos | null {
    return this.all.find((sos) => !sos.handled) ?? null;
  }

  private told(sos: OwnSos | null, as: (sos: object | null) => object | null, status: number): Response {
    if (sos === null || !this.isOlder) return Response.json(as(sos), { status });
    return olderApi(Response.json(as({ id: sos.id, sent_at: sos.sent_at, safe: sos.safe }), { status }));
  }

  private standsFor = (hold: string | null): OwnSos | null =>
    this.isOlder ? null : (this.all.find((sos) => hold !== null && sos.holds.includes(hold)) ?? null);

  /** What it holds as the test begins, or as something else of the technician's did it. */
  has(sos: Partial<OwnSos>): void {
    const kept = {
      id: this.newId(),
      sent_at: new Date().toISOString(),
      safe: false,
      handled: false,
      holds: [],
      ...sos,
    };
    this.all.splice(0, this.all.length, kept);
  }

  /** `GET /api/tech/sos?hold=` */
  asked(url: string): Response {
    const hold = this.isOlder ? null : new URL(url, "https://tech.test").searchParams.get("hold");
    const { open } = this;
    const sos = hold === null || open?.safe === false ? open : this.standsFor(hold);
    return this.told(sos, (told) => ({ sos: told }), 200);
  }

  /** `POST /api/tech/sos` */
  raised(init: RequestInit | undefined): Response {
    const hold = new Headers(init?.headers).get("X-Client-Event-Id") ?? crypto.randomUUID();
    const known = this.standsFor(hold);
    if (known === null) {
      if (this.open === null)
        this.all.push({
          id: this.newId(),
          sent_at: new Date().toISOString(),
          safe: false,
          handled: false,
          holds: [hold],
        });
      else if (this.open.safe)
        this.change({ safe: false, sent_at: new Date().toISOString(), holds: [...this.open.holds, hold] });
      else this.change({ holds: [...this.open.holds, hold] });
    }
    const sos = this.open?.safe === false ? this.open : (known ?? this.open);
    return this.told(sos, (told) => told, 201);
  }

  /** `POST /api/tech/sos/{id}/safe` */
  safe(init: RequestInit | undefined): Response {
    const { open } = this;
    const said = JSON.parse((init?.body ?? "null") as string) as SafeSaid | null;
    const isOfIt =
      this.isOlder ||
      said === null ||
      (said.sent_at === open?.sent_at && open.holds.every((hold) => said.holds.includes(hold)));
    if (open === null || !isOfIt)
      return Response.json({ error: { code: "not_found", request_id: "test" } }, { status: 404 });
    this.change({ safe: true, holds: [...new Set([...open.holds, ...(said?.holds ?? [])])] });
    return new Response(null, { status: 204 });
  }

  /** Ops mark it handled. */
  handled(): void {
    this.change({ handled: true });
  }

  private change(to: Partial<OwnSos>): void {
    const at = this.all.findIndex((sos) => !sos.handled);
    const was = this.all[at];
    if (was !== undefined) this.all[at] = { ...was, ...to };
  }
}
