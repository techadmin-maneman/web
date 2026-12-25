// Under a finger a control answers 48 px across. The client app's bell and the initials beside it meet, and a press
// anywhere on either is still its own (../presses.ts).

import * as appCopy from "../../apps/app/src/content.ts";
import { expectAFinger, expectPressesTheirOwn } from "../presses.ts";
import { expect, test } from "../support.ts";
import { fittedClient } from "./fitted.ts";
import { logIn } from "./signed-in.ts";

test.use({ hasTouch: true, isMobile: true });

test("gives a press on the bell to it alone, and one on the initials", async ({ page }) => {
  await logIn(page, fittedClient().mobile);
  await expect(page.getByRole("link", { name: appCopy.titles.profile })).toBeVisible();
  await expectAFinger(page);
  await expectPressesTheirOwn(page);
});
