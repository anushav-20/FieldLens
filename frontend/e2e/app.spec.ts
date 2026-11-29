import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, email = "staff@fieldlens.dev") {
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("Password123!");
  await page.getByRole("button", { name: "Sign in" }).last().click();
  await expect(page.getByRole("heading", { name: /Hello/ })).toBeVisible();
}

test("profile shows a sourced climate record", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Search" }).click();
  await page.getByRole("link", { name: /CO-01/ }).click();
  await expect(page.getByText("Climate record at a glance")).toBeVisible();
  await page.getByRole("tab", { name: "Climate record" }).click();
  await expect(page.getByRole("link", { name: "source record" }).first()).toBeVisible();
});

test("saved profile opens offline and offline changes sync later", async ({ page, context }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Search" }).click();
  await page.getByRole("link", { name: /CO-02/ }).click();
  await page.getByRole("button", { name: /Save to favorites|Saved offline/ }).click();
  await expect(page.getByRole("button", { name: "★ Saved offline" })).toBeVisible();
  await page.getByRole("link", { name: "Saved" }).click();
  await expect(page.getByRole("link", { name: /CO-02/ }).first()).toBeVisible();

  await context.setOffline(true);
  await page.getByRole("link", { name: /CO-02/ }).first().click();
  await expect(page.getByText(/Showing saved data/)).toBeVisible();
  // Change made offline: create a collection and add this legislator.
  const trip = `Offline trip ${Date.now()}`;
  await page.getByLabel("New collection name").fill(trip);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText(/Offline · \d+ to sync/)).toBeVisible();

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText(/Offline ·|Syncing/)).toHaveCount(0, { timeout: 10_000 });
  await page.getByRole("link", { name: "Saved" }).click();
  await expect(page.getByText(trip)).toBeVisible();
  await expect(page.getByText("not yet synced")).toHaveCount(0);
});

test("district map lists stats and the representative", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Map", exact: true }).click();
  await page.locator("path.leaflet-interactive").first().click({ force: true });
  await expect(page.getByRole("link", { name: /Rep\./ })).toBeVisible();
});

test("admin sees product analytics", async ({ page }) => {
  await signIn(page, "admin@fieldlens.dev");
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByText("Product analytics · last 30 days")).toBeVisible();
});
