// Checks that need no sign-in: the site is up, signing in is offered, and no secret reaches the browser.
import { expect, test } from "@playwright/test";

test("e2e › the live site loads and offers Google sign-in @phone", async ({ page }) => {
  await page.context().clearCookies();
  await page.goto("/");
  await expect(page).toHaveURL(/sign-in/);
  await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeEnabled();
  await expect(page.getByText(/isn't set up on this machine/)).toHaveCount(0); // Supabase is configured
});

test("e2e › no API key reaches the browser", async ({ page }) => {
  const bodies: string[] = [];
  page.on("response", async (r) => {
    if (/\.(js|html)(\?|$)|\/$|sign-in/.test(r.url())) bodies.push(await r.text().catch(() => ""));
  });
  await page.context().clearCookies();
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const all = bodies.join("\n") + (await page.content());
  expect(all).not.toMatch(/sk-ant-[A-Za-z0-9_-]{10,}|sk-proj-[A-Za-z0-9_-]{10,}|ANTHROPIC_API_KEY=|OPENAI_API_KEY=/);
});

test("e2e › signed out, the AI route answers 401", async ({ request }) => {
  // Needs feat/real-session on the deployment; before it, every caller is the demo visitor.
  const r = await request.post("/api/notes/analyze", { data: {}, headers: { cookie: "" } });
  expect(r.status()).toBe(401);
});
