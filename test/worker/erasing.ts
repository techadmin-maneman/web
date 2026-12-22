import { env } from "cloudflare:workers";
import { erasePerson, personWithMobile, type ErasureSummary } from "../../src/domain/privacy/erasure.ts";
import { createLogger } from "../../src/log.ts";
import { NOW } from "./clock.ts";

/** Erases whoever has this number, as ops do from their page, without the route's checks or queues. */
export async function eraseByMobile(mobileE164: string, now: Date = NOW): Promise<ErasureSummary | null> {
  const personId = await personWithMobile(env.DB, mobileE164);
  return personId === null ? null : erasePerson({ env, personId, now, log: createLogger() });
}
