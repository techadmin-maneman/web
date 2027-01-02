// Payroll's claims (src/domain/hr/claims.ts): dated from when they are taken, kept as the work goes, and let go by their
// holder alone.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { claimed } from "../../../src/domain/hr/claims.ts";
import { markDatabase, NOW } from "../basics.ts";

let at: number;
const clock = () => new Date(at);
const later = (minutes: number) => {
  at += minutes * 60_000;
};
const take = (work: Parameters<typeof claimed<string>>[3]) => claimed(env.DB, "send:2026-12", clock, work);
const standing = async () => (await env.DB.prepare("SELECT held_until FROM hr_claims").all()).results.length;

beforeEach(async () => {
  await markDatabase();
  at = NOW.getTime();
});

describe("a claim on payroll's work", () => {
  it("is one run's at a time, and free again once that run is done", async () => {
    expect(await take(() => take(() => Promise.resolve("second")))).toBe("busy");
    expect(await take(() => Promise.resolve("next"))).toBe("next");
    expect(await standing()).toBe(0);
  });

  it("is kept by a run that goes on past ten minutes", async () => {
    const done = await take(async (claim) => {
      for (let person = 0; person < 4; person += 1) {
        later(6);
        await claim.keep();
      }
      return take(() => Promise.resolve("second"));
    });
    expect(done).toBe("busy");
  });

  it("taken by another once it lapsed, ends the first as busy and is not let go by it", async () => {
    let held = 0;
    const first = await take(async (claim) => {
      later(11);
      const second = await take(async (theirs) => {
        await expect(claim.keep()).rejects.toThrow();
        await env.DB.prepare("DELETE FROM hr_claims WHERE held_until <= ?1").bind(clock().toISOString()).run();
        held = await standing();
        await theirs.keep();
        return "second";
      });
      expect(second).toBe("second");
      await claim.keep();
      return "first";
    });
    expect(first).toBe("busy");
    expect(held).toBe(1);
  });

  it("run over, leaves the claim of the run that took it standing", async () => {
    let go: () => void = () => undefined;
    const waits = new Promise<void>((done) => (go = done));
    let second: Promise<string> = Promise.resolve("");
    await take(async () => {
      later(11);
      second = take(async () => {
        await waits;
        return "second";
      });
      while (
        (await env.DB.prepare("SELECT 1 FROM hr_claims WHERE held_until > ?1").bind(clock().toISOString()).first()) ===
        null
      );
      return "first";
    });
    expect(await standing()).toBe(1);
    go();
    expect(await second).toBe("second");
  });

  it("lets a write start for five minutes after it was kept, and no later", async () => {
    await take(async (claim) => {
      const may = await claim.keep();
      later(4);
      expect(may()).toBe(true);
      later(1);
      expect(may()).toBe(false);
      return "done";
    });
  });
});
