import { expect, type Page } from "@playwright/test";
import { SEED_PASSWORD } from "../../scripts/seed/data.js";

export const ARTIFACTS = new URL("./.artifacts/", import.meta.url).pathname;

export async function signInAs(page: Page, user: string, password = SEED_PASSWORD): Promise<void> {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(`${user}@learnapy.test`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function expectOnOverview(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/w\/[^/]+\/overview$/);
  await expect(page.getByRole("heading", { name: /Welcome back/ })).toBeVisible();
}
