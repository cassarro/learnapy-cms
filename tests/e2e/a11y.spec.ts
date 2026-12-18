import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { expectOnOverview, signInAs } from "./fixtures.js";

/** WCAG 2.x A/AA checks (including colour contrast) on the main screens. */
async function expectNoViolations(page: Page, label: string) {
  await page.waitForTimeout(300);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const summary = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  expect(summary, `${label} has accessibility violations`).toEqual([]);
}

test("sign-in, overview, members, dialogs and planned modules meet WCAG AA", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expectNoViolations(page, "Sign-in");

  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Enter a valid email address")).toBeVisible();
  await expectNoViolations(page, "Sign-in with errors");

  await signInAs(page, "admin");
  await expectOnOverview(page);
  await expectNoViolations(page, "Overview");

  await page.goto("/w/ws-primary-maths/settings/members");
  await expect(page.getByRole("cell", { name: /Casey Creator/ })).toBeVisible();
  await expectNoViolations(page, "Members");

  await page.getByRole("button", { name: "Add member" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectNoViolations(page, "Add member dialog");
  await page.keyboard.press("Escape");

  await page.goto("/w/ws-primary-maths/settings");
  await expect(page.getByText("Workspace details")).toBeVisible();
  await expectNoViolations(page, "Settings");

  await page.goto("/w/ws-primary-maths/curriculum");
  await expect(page.getByText("Curriculum is not available yet")).toBeVisible();
  await expectNoViolations(page, "Planned module");

  await page.goto("/platform/organisations");
  await expect(page.getByRole("heading", { name: "Organisations" })).toBeVisible();
  await expectNoViolations(page, "Organisations");
});

test("no-access screen meets WCAG AA", async ({ page }) => {
  await signInAs(page, "noaccess");
  await expect(page.getByRole("heading", { name: "No access yet" })).toBeVisible();
  await expectNoViolations(page, "No access");
});
