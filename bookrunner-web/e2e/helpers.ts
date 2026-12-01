import { expect, type Page, test } from "@playwright/test";

export const signedIn = Boolean(process.env.E2E_STORAGE_STATE);

/** Skip the rest of the file when there's no saved sign-in (see e2e/README.md). */
export function needsSignIn() {
  test.skip(!signedIn, "Needs E2E_STORAGE_STATE: a saved sign-in (see e2e/README.md)");
}

/** Type a note in the capture box and send it to the AI step; resolves when the review shows. */
export async function analyze(page: Page, note: string) {
  await page.goto("/");
  await page.getByLabel("Your note").fill(note);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByLabel("What we'll save")).toBeVisible();
}

/** Save the review step. */
export async function saveReview(page: Page) {
  const save = page.getByRole("button", { name: "Save", exact: true }).last();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
}
