import { expect, test } from "@playwright/test";
import { expectOnOverview, signInAs } from "./fixtures.js";

/** Curriculum review workflow and role boundaries in the admin web (seeded synthetic demo data). */

test("curriculum staff review a detected change and see the new revision in the catalogue", async ({ page }) => {
  await signInAs(page, "curriculum");
  await expect(page).toHaveURL(/\/platform\/curriculum$/);
  await expect(page.getByRole("heading", { name: "Curriculum", level: 1 })).toBeVisible();
  await expect(page.getByText("Mathematics · Years 7 and 8")).toBeVisible();

  await page.getByRole("link", { name: "Changes", exact: true }).click();
  await page.getByRole("link", { name: /Synthetic demo document \(v2\)/ }).click();
  const approve = page.getByRole("button", { name: "Approve changes" });
  await expect(page.getByText("1 unresolved change need a decision")).toBeVisible();
  await expect(approve).toBeDisabled();

  await page.getByRole("group", { name: "Decision" }).getByRole("button", { name: "Accept" }).click();
  await expect(approve).toBeEnabled();
  await approve.click();
  await expect(page.getByText("Approved and applied")).toBeVisible();
  await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible();

  await page.goto("/platform/objectives?cw=demo-fw--mathematics--stage");
  await page.getByLabel("Search").fill("place value");
  await page.getByRole("link", { name: /place value of any digit in a whole number up to 10 000/ }).click();
  await expect(page.getByText("Revision history")).toBeVisible();
  await expect(page.getByText("r2", { exact: true }).first()).toBeVisible();
  await expect(page.getByLabel("Compare")).toBeVisible();
});

test("organisation admins see coverage but not the curriculum administration", async ({ page }) => {
  await signInAs(page, "orgadmin");
  await expectOnOverview(page);
  await page.goto("/w/ws-primary-maths/curriculum");
  await expect(page.getByRole("link", { name: "Coverage", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sources", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Coverage", exact: true }).click();
  await expect(page.getByText("How coverage is counted")).toBeVisible();

  await page.goto("/platform/curriculum/sources");
  await expect(page.getByText("Platform staff only")).toBeVisible();
});

test("read-only members can browse objectives without edit controls", async ({ page }) => {
  await signInAs(page, "viewer");
  await expectOnOverview(page);
  await page.goto("/w/ws-primary-maths/curriculum");
  await expect(page.getByRole("button", { name: "Manage selection" })).toHaveCount(0);
  await page.goto("/w/ws-primary-maths/objectives?cw=mt-lof--mathematics--years-7-8");
  await expect(page.getByText("I can identify odd and even numbers.").first()).toBeVisible();
});
