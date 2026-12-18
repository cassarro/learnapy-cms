import { expect, test } from "@playwright/test";
import { ARTIFACTS, expectOnOverview, signInAs } from "./fixtures.js";

test.describe("authentication and access control", () => {
  test("unauthenticated visitors are redirected to sign-in and returned afterwards", async ({ page }) => {
    await page.goto("/w/ws-primary-maths/settings");
    await expect(page).toHaveURL(/\/sign-in\?redirect=/);
    await page.screenshot({ path: `${ARTIFACTS}phase1-sign-in.png`, animations: "disabled" });

    await page.getByLabel("Email").fill("manager@learnapy.test");
    await page.getByLabel("Password").fill("Studio-Local-Only-1");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/w\/ws-primary-maths\/settings$/);
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  });

  test("wrong password shows a generic error", async ({ page }) => {
    await signInAs(page, "admin", "wrong-password");
    await expect(page.getByRole("alert")).toContainText("The email or password is incorrect.");
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("platform administrator signs in, navigates and signs out", async ({ page }) => {
    await signInAs(page, "admin");
    await expectOnOverview(page);

    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: /Content Library.*Planned/ })).toBeVisible();
    await expect(nav.getByRole("link", { name: /Settings/ })).toBeVisible();

    await page.getByRole("button", { name: "Switch workspace" }).click();
    await page.getByRole("menuitem", { name: /Primary Mathematics/ }).click();
    await expect(page).toHaveURL(/\/w\/ws-primary-maths\/overview$/);
    await expect(page.getByText("Module availability")).toBeVisible();
    await page.screenshot({ path: `${ARTIFACTS}phase1-admin-overview.png`, fullPage: true, animations: "disabled" });

    await nav.getByRole("link", { name: /Curriculum/ }).click();
    await expect(page.getByRole("heading", { name: "Curriculum", level: 1 })).toBeVisible();
    await nav.getByRole("link", { name: /Content Library/ }).click();
    await expect(page.getByText("Content Library is not available yet")).toBeVisible();

    await page.getByRole("link", { name: "Organisations" }).click();
    await expect(page.getByRole("heading", { name: "Organisations" })).toBeVisible();
    await expect(page.getByText("Synthetic Demo Organisation")).toBeVisible();
    await page.screenshot({ path: `${ARTIFACTS}phase1-platform-organisations.png`, fullPage: true, animations: "disabled" });

    await page.getByRole("button", { name: /Account menu/ }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in/);

    await page.goto("/w/ws-primary-maths/overview");
    await expect(page).toHaveURL(/\/sign-in\?redirect=/);
  });

  test("an authenticated user without a CMS membership is denied", async ({ page }) => {
    await signInAs(page, "noaccess");
    await expect(page.getByRole("heading", { name: "No access yet" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
    await page.screenshot({ path: `${ARTIFACTS}phase1-no-access.png`, animations: "disabled" });

    await page.goto("/w/ws-primary-maths/settings/members");
    await expect(page.getByRole("heading", { name: "No access yet" })).toBeVisible();
    await expect(page.getByText("Morgan Manager")).toHaveCount(0);
  });

  test("an unverified email address is blocked", async ({ page }) => {
    await signInAs(page, "unverified");
    await expect(page.getByRole("heading", { name: "Verify your email" })).toBeVisible();
  });

  test("a content creator cannot reach member management or platform administration", async ({ page }) => {
    await signInAs(page, "creator");
    await expectOnOverview(page);
    await page.goto("/w/ws-primary-maths/settings");
    await expect(page.getByRole("link", { name: "Members" })).toHaveCount(0);
    await page.goto("/w/ws-primary-maths/settings/members");
    await expect(page.getByText("You do not have permission to view members")).toBeVisible();
    await page.goto("/w/ws-other-org/overview");
    await expect(page.getByText("Workspace unavailable")).toBeVisible();
    await page.goto("/platform/organisations");
    await expect(page.getByText("Platform staff only")).toBeVisible();
  });

  test("password recovery shows a neutral confirmation", async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
    await page.getByLabel("Email").fill("someone-unknown@learnapy.test");
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByText(/If an account exists for/)).toBeVisible();
  });
});
