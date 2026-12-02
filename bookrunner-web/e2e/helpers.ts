import { expect, type Page, test } from "@playwright/test";

/**
 * Signed-in tests used the "Try with sample data" button, which the sign-in page no longer has
 * (we demo with our own accounts, and Google sign-in can't be automated). They skip, with the
 * reason, unless the page offers that button again.
 */
export async function signInWithDemo(page: Page) {
  await page.context().clearCookies();
  await page.goto("/sign-in");
  const demo = page.getByRole("button", { name: "Try with sample data" });
  test.skip((await demo.count()) === 0 || !(await demo.isEnabled()), "No sample-data sign-in on this site; signed-in flows are checked by hand with a team account");
  await demo.click();
  await expect(page.getByRole("heading", { name: "Hi there. How did your last chat go?" })).toBeVisible();
}

/** Type a note in the capture box and send it to the AI step; resolves when the review shows. */
export async function analyze(page: Page, note: string) {
  await page.getByLabel("Your note").fill(note);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByLabel("What we'll save")).toBeVisible();
}

/** Save the review step. */
export async function saveReview(page: Page) {
  const save = page.getByRole("button", { name: "Save", exact: true }).last();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByRole("button", { name: "Undo" }).first()).toBeVisible();
}
