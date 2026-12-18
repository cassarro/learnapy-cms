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
  await expect(page.getByRole("heading", { name: "Workspace details" })).toBeVisible();
  await expectNoViolations(page, "Settings");

  await page.goto("/w/ws-primary-maths/content");
  await expect(page.getByText("Content Library is not available yet")).toBeVisible();
  await expectNoViolations(page, "Planned module");

  await page.goto("/platform/organisations");
  await expect(page.getByRole("heading", { name: "Organisations" })).toBeVisible();
  await expectNoViolations(page, "Organisations");
});

test("Curriculum and Learning Objectives modules meet WCAG AA", async ({ page }) => {
  await signInAs(page, "curriculum");
  await expect(page).toHaveURL(/\/platform\/curriculum/);
  await expect(page.getByText("Mathematics · Years 7 and 8")).toBeVisible();
  await expectNoViolations(page, "Curriculum overview (staff)");

  for (const [tab, marker] of [
    ["explorer", "Year 7"],
    ["versions", "2025/26"],
    ["changes", "Synthetic demo document (v2)"],
    ["sources", "Automated access not permitted"],
    ["sync", "Sync and upload runs"],
    ["health", "Background jobs"],
  ] as const) {
    await page.goto(`/platform/curriculum/${tab}`);
    await expect(page.getByText(marker).first()).toBeVisible();
    await expectNoViolations(page, `Curriculum ${tab}`);
  }

  await page.goto("/platform/curriculum/changes");
  await page.getByRole("link", { name: /Synthetic demo document \(v2\)/ }).click();
  await expect(page.getByRole("button", { name: "Approve changes" })).toBeVisible();
  await expectNoViolations(page, "Change set review");

  await page.goto("/platform/curriculum/sources");
  await page.getByRole("button", { name: "Upload official document" }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectNoViolations(page, "Upload dialog");
  await page.keyboard.press("Escape");

  await page.goto("/platform/objectives?cw=mt-lof--mathematics--years-7-8");
  await expect(page.getByText("I can identify odd and even numbers.").first()).toBeVisible();
  await expectNoViolations(page, "Objective catalogue");
  await page.getByRole("link", { name: "I can identify odd and even numbers." }).first().click();
  await expect(page.getByText("Revision history")).toBeVisible();
  await expectNoViolations(page, "Objective detail");
});

test("organisation Curriculum views meet WCAG AA", async ({ page }) => {
  await signInAs(page, "orgadmin");
  await expectOnOverview(page);
  await page.goto("/w/ws-primary-maths/curriculum/coverage");
  await expect(page.getByText("How coverage is counted")).toBeVisible();
  await expectNoViolations(page, "Coverage");
  await page.goto("/w/ws-primary-maths/curriculum");
  await page.getByRole("button", { name: "Manage selection" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectNoViolations(page, "Curriculum selection dialog");
});

test("no-access screen meets WCAG AA", async ({ page }) => {
  await signInAs(page, "noaccess");
  await expect(page.getByRole("heading", { name: "No access yet" })).toBeVisible();
  await expectNoViolations(page, "No access");
});
