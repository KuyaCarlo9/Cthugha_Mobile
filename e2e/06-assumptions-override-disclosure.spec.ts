import { expect, test } from "@playwright/test";

test.describe("E2E-06: Assumptions, Heuristics & Override Disclosure Ledger", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("overriding Design Density to 0.18 and Fitting Multiplier to 1.15 updates badge count to 2, renders [USER OVERRIDE] pills, and resets cleanly", async ({
    page,
  }) => {
    // Switch to Imperial (US) so 0.18 gpm/ft² is entered directly
    await page.getByTestId("unit-btn-US").click();

    await expect(page.getByTestId("l2-override-badge")).toHaveText("0");

    // Open L2 drawer
    await page.getByTestId("toggle-l2-drawer").click();
    await expect(page.getByTestId("input-level-2-drawer")).toHaveAttribute("aria-expanded", "true");

    // Override Design Density to 0.18 gpm/ft²
    const densityInput = page.getByTestId("input-override-density");
    await densityInput.fill("0.18");
    await densityInput.blur();

    // Override Fitting Multiplier to 1.15
    const fittingInput = page.getByTestId("input-fitting-multiplier");
    await fittingInput.fill("1.15");
    await fittingInput.blur();

    await expect(page.getByTestId("l2-override-badge")).toHaveText("2");

    const isMobile = await page.getByTestId("split-workspace-mobile").isVisible();
    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }

    const assumptionsStrip = page.getByTestId("assumptions-strip");
    await expect(assumptionsStrip).toBeVisible();

    const densityPill = page.getByTestId("assumption-pill-DESIGN_DENSITY");
    const fittingPill = page.getByTestId("assumption-pill-FITTING_MULTIPLIER");

    await expect(densityPill).toContainText("[USER OVERRIDE]");
    await expect(densityPill).toContainText("0.18");
    await expect(fittingPill).toContainText("[USER OVERRIDE]");
    await expect(fittingPill).toContainText("1.15");

    // Reset via per-field reset buttons in L2 drawer
    if (isMobile) {
      await page.getByTestId("mobile-tab-inputs").click();
    }

    await page.getByTestId("reset-density").click();
    await page.getByTestId("reset-fitting-multiplier").click();

    await expect(page.getByTestId("l2-override-badge")).toHaveText("0");

    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }

    await expect(densityPill).toContainText("[CODE DEFAULT]");
    await expect(fittingPill).toContainText("[HEURISTIC]");
  });
});
