import { expect, test } from "@playwright/test";
import { ARTIFACTS, expectOnOverview, signInAs } from "./fixtures.js";

test("curriculum manager adds, edits and removes a member; changes are audited", async ({ page }) => {
  await signInAs(page, "manager");
  await expectOnOverview(page);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Members" }).click();
  await expect(page.getByRole("cell", { name: /Casey Creator/ })).toBeVisible();

  await page.getByRole("button", { name: "Add member" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Add member" }).click();
  await expect(dialog.getByText("Enter a valid email address")).toBeVisible();

  await dialog.getByLabel("Email").fill("noaccess@learnapy.test");
  await dialog.getByLabel("Educator").check();
  await dialog.getByRole("button", { name: "Add member" }).click();
  await expect(page.getByText("noaccess@learnapy.test added to the workspace")).toBeVisible();
  await expect(dialog).toBeHidden();
  const row = page.getByRole("row", { name: /noaccess@learnapy.test/ });
  await expect(row.getByText("Educator")).toBeVisible();
  await page.screenshot({ path: `${ARTIFACTS}phase1-members.png`, fullPage: true, animations: "disabled" });

  await row.getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Edit roles" }).click();
  await page.getByRole("dialog").getByLabel("Content Reviewer").check();
  await page.getByRole("dialog").getByRole("button", { name: "Save roles" }).click();
  await expect(row.getByText("Content Reviewer")).toBeVisible();

  await row.getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Remove from workspace" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("row", { name: /noaccess@learnapy.test/ })).toHaveCount(0);

  await page.getByRole("link", { name: "Audit log" }).click();
  await expect(page.getByRole("cell", { name: "Member added" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Member roles changed" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Member removed" })).toBeVisible();
});

test("responsive shell: mobile navigation drawer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAs(page, "manager");
  await expectOnOverview(page);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  await page.getByRole("button", { name: "Open navigation" }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("navigation", { name: "Main" })).toBeVisible();
  await page.screenshot({ path: `${ARTIFACTS}phase1-mobile-nav.png`, animations: "disabled" });
  await drawer.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(drawer).toBeHidden();
});
