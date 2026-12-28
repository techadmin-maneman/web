// What the technician page browser tests share (technicians*.e2e.ts): the technicians and their leave, the calls the
// pages make, the roster opened with the API answering them, and a technician's own page.

import type { Page } from "@playwright/test";
import { expect } from "../support.ts";
import {
  BOARD,
  answer,
  json,
  LEAVE_CANCELLED,
  LEAVE_RECORDED,
  NO_LEAVE,
  SANDEEP_LEAVE,
  STOCK,
  TASKS_READ_ON,
  TECHNICIAN_WORK,
  TECHNICIANS,
  type Answers,
  type Call,
} from "./fixtures.ts";
import { NO_ITEMS } from "./fixtures/kits.ts";
import { shell, technicians } from "../../apps/ops/src/content.ts";
import { drawerNamed } from "./form-drawer.ts";

export const IMRAN = "88000000-0000-4000-8000-000000000001";

export const SANDEEP = "88000000-0000-4000-8000-000000000002";

export const FAIZAN = "88000000-0000-4000-8000-000000000003";

export const REVOKE = `/api/technicians/${IMRAN}/devices/a41c09e27f3b/revoke` as const;

export const LEAVE = `/api/technicians/${IMRAN}/leave` as const;

export const CANCEL = `/api/technicians/${SANDEEP}/leave/89000000-0000-4000-8000-000000000001/cancel` as const;

export const READ_ROSTER = "GET /api/technicians" as const satisfies Call;

export const READ_WORK = "GET /api/technicians/work" as const satisfies Call;

export const READ_STOCK = "GET /api/stock" as const satisfies Call;

export const READ_KIT = "GET /api/technicians/{id}/kit" as const satisfies Call;

export const IMRANS_LEAVE = `GET ${LEAVE}` as const satisfies Call;

export const SANDEEPS_LEAVE = `GET /api/technicians/${SANDEEP}/leave` as const satisfies Call;

export const FAIZANS_LEAVE = `GET /api/technicians/${FAIZAN}/leave` as const satisfies Call;

export const REVOKE_IT = `POST ${REVOKE}` as const satisfies Call;

export const RECORD_LEAVE = `POST ${LEAVE}` as const satisfies Call;

export const CANCEL_LEAVE = `POST ${CANCEL}` as const satisfies Call;

export const PHONE = "Revoke Imran Qureshi’s phone (Chrome on Android · 7f3b)";

// --ink, a primary button's own
export /**
 * What the roster and each technician's page are answered with, and `changed` over them. A newer answer() passes
 * nothing on to an older one, so a spec that changes one answer midway sends the whole set again.
 */
function answersWith(changed: Answers = {}): Answers {
  return {
    [READ_ROSTER]: json(TECHNICIANS),
    [READ_WORK]: json(TECHNICIAN_WORK),
    "GET /api/dispatch": json(BOARD),
    [IMRANS_LEAVE]: json(NO_LEAVE),
    [SANDEEPS_LEAVE]: json(SANDEEP_LEAVE),
    [FAIZANS_LEAVE]: json(NO_LEAVE),
    [READ_STOCK]: json(STOCK),
    [READ_KIT]: json(NO_ITEMS),
    "GET /api/stock/demand": json({ days: 28, kits_short: [] }),
    [REVOKE_IT]: json({ revoked_at: "2027-09-22T06:00:00.000Z" }),
    [RECORD_LEAVE]: json(LEAVE_RECORDED),
    [CANCEL_LEAVE]: json(LEAVE_CANCELLED),
    ...changed,
  };
}

export async function open(page: Page, changed: Answers = {}): Promise<void> {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, answersWith(changed));
  await page.goto("/technicians");
  await expect(page.getByRole("heading", { level: 1, name: technicians.title })).toBeVisible();
}

/** Opens a technician's page from the roster by their name, on the tab named, or on their week. */
export async function pageOf(page: Page, name: string, tab?: string) {
  // One switched off is in the folded panel beneath the roster: it is opened first.
  const link = page.getByRole("link", { name, exact: true });
  // The folded panel's head, by its heading's id.
  const fold = page.locator("#switched-off");
  await expect(link.or(fold).first()).toBeVisible();
  if (!(await link.isVisible())) await fold.click();
  await link.click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  if (tab !== undefined) await page.getByRole("link", { name: tab, exact: true }).click();
  return page.getByRole("main");
}

/** A technician's details, in the drawer Edit details opens on their page. */
export async function detailsOf(page: Page, name: string) {
  await pageOf(page, name);
  await page.getByRole("button", { name: technicians.head.edit }).click();
  return drawerNamed(page, name);
}

/** Back to the roster from a technician's page. */
export async function backToRoster(page: Page) {
  await page.getByRole("navigation", { name: shell.crumbs }).getByRole("link", { name: technicians.title }).click();
  await expect(page.getByRole("table").first()).toBeVisible();
}
